import { getDatabase, run } from '../../db/connection'
import { ensureTemporaryPayrollSchema } from '../../db/temporaryPayrollSchema'
import { loadActiveSideTotals, type ActiveSideTotals } from './activeSideTotals'
import { parseDeclarationWorkbook, type DeclarationParseRow } from './declarationWorkbook'
import { readTemporaryPayrollTotals, setTemporaryPayrollStatus } from './temporaryPayrollStore'
import { readUnitSettings } from '../unitSettings'
import {
  isReconcilePassed,
  partitionDeclarationRows,
  reconcileInsurance,
  summarizeDeclaration,
  type ClassifiedDeclarationRow,
  type DeclarationSummary,
  type InsuranceSideReconcile,
  type LargeMedicalDerivation,
  type TemporaryPayrollReconcileReport
} from '../../../shared/insuranceDeclaration'

export type { TemporaryPayrollReconcileReport }

/**
 * 月度核对：把在职、临时、申报三方摆在一起，全部通过才允许往下走。
 *
 * 顺序是定死的——**缺行先于人数，人数先于金额**。9 月那 3,651.15 的差额，如果先跑人数，
 * 第一眼就是「申报 246 人、本地 245 人，少一个」，根本不用去猜金额怎么拆。
 * 而「该有的行到底到齐没有」要排在人数之前：人数和金额都是拿已有的行算的，行本身缺了，
 * 这两道关卡算出来的一切都是在错的基数上比。
 * 金额差异仍然照常展示供排查，但前两道不过就不放行。
 *
 * 这个函数是唯一的关卡入口：界面走它，后台生成也走它，不存在绕过页面直接生成的路径。
 */

export async function runTemporaryPayrollReconcile(
  period: string,
  declarationFilePath: string
): Promise<TemporaryPayrollReconcileReport> {
  await ensureTemporaryPayrollSchema(await getDatabase())

  const declaration = await parseDeclarationWorkbook(declarationFilePath)
  const partition = partitionDeclarationRows(declaration.rows, period)
  const summary = summarizeDeclaration(partition.current)

  const active = await loadActiveSideTotals(period)
  const temporary = await readTemporaryPayrollTotals(period)

  // 大额医疗互助按人头收，临时人员工资表已不再逐人填，改按标准 × 参保人数补出来。
  const unit = await readUnitSettings()
  const largeMedical = deriveLargeMedical({
    rate: Number(unit.largeMedicalMonthlyRate ?? 0),
    declaration: summary,
    reportedPersonal: temporary.personal['medical-large'] ?? 0,
    reportedEmployer: temporary.employer['medical-large'] ?? 0,
    // 大额与基本医疗共用「医疗」参保开关，人数以基本医疗为准。
    headcount: temporary.headcount['medical-large'] || temporary.headcount['medical-basic'] || 0
  })
  const temporaryPersonal = { ...temporary.personal }
  const temporaryEmployer = { ...temporary.employer }
  const temporaryHeadcount = { ...temporary.headcount }
  if (largeMedical.source === 'derived') {
    temporaryPersonal['medical-large'] = largeMedical.derivedAmount
    temporaryEmployer['medical-large'] = largeMedical.derivedAmount
    temporaryHeadcount['medical-large'] = largeMedical.headcount
  }

  const insurance = reconcileInsurance({
    declaration: summary,
    temporaryPersonal,
    temporaryEmployer,
    temporaryHeadcount,
    activePersonal: active.personal,
    // 在职「医疗保险」是合并字段，按合并口径核对；不按人数 × 单价拆。
    activeMedicalPersonalMerged: active.medicalPersonalMerged,
    activeHeadcount: buildActiveHeadcount(active)
  })

  const blockers: string[] = []

  // ① 申报文件缺行：必须排在人数和金额之前。
  //
  // 后面每一道关卡都是拿已有的行去算的，谁都不会问「该有的行到齐没有」。金额零初始化后
  // 累加，缺行与申报 0 元同形；单位侧在职金额又是「申报 − 临时」分摊的。
  //
  // 后果分两种，都要这一关来兜：
  //   - 临时侧那一项有金额 → 分摊为负会响，但它说的是「临时侧金额大于申报，先查临时工资表」，
  //     把人指向了完全无辜的文件；
  //   - 临时侧那一项也是 0 → 0 − 0 = 0 永远自洽，金额和人数两关全都不响。工伤、生育只有
  //     单位侧，临时人员没参这两项的月份，整组漏掉就是彻底静默。
  const missingSides = insurance.items.flatMap((entry) =>
    [entry.personal, entry.employer]
      .filter((side): side is InsuranceSideReconcile => Boolean(side?.declaredMissing))
      .map((side) => `${entry.label}（${side.side === 'personal' ? '个人' : '单位'}）`)
  )
  if (missingSides.length) {
    blockers.push(
      `申报文件的当期正常应缴里缺少：${missingSides.join('、')}。` +
        `本月有人参保的险种都应当有对应的行，常见原因是漏了人社局、医保局、机关事业养老处中某一家的数据，` +
        `请确认申报文件是否下全`
    )
  }

  // ② 人数。
  for (const entry of insurance.items) {
    if (entry.headcountConflict?.length) {
      blockers.push(
        `「${entry.label}」申报各行人数不一致（${entry.headcountConflict.join('、')}），先核实申报文件`
      )
    } else if (entry.headcountMatched === false) {
      blockers.push(
        `「${entry.label}」人数对不上：申报 ${entry.declaredHeadcount} 人，` +
          `在职 ${entry.activeHeadcount ?? 0} 人 + 临时 ${entry.temporaryHeadcount} 人`
      )
    }
  }

  // ③ 认不出来的申报行：不得静默忽略。
  const unclassified = partition.unclassified.map((item) => ({
    rowIndex: item.row.rowIndex,
    itemName: item.row.itemName,
    reason: item.failure.reason
  }))
  if (unclassified.length) {
    blockers.push(`申报文件有 ${unclassified.length} 行认不出险种或缴费方，必须先确认归属`)
  }

  // ④ 申报文件跨了多个月：口径不清时不放行。
  if (declaration.periods.length > 1) {
    blockers.push(`申报文件覆盖了多个期间（${declaration.periods.join('、')}），请确认本期范围`)
  }

  // ⑤ 金额：可核对项的差额，以及分摊为负。
  for (const entry of insurance.items) {
    for (const side of [entry.personal, entry.employer]) {
      if (!side) continue
      const sideName = side.side === 'personal' ? '个人' : '单位'
      if (side.negative) {
        blockers.push(
          `「${entry.label}」${sideName}分摊为负 ${side.active}：临时侧金额大于申报，先查临时工资表`
        )
      } else if (side.matched === false) {
        blockers.push(
          `「${entry.label}」${sideName}差额 ${side.difference}：申报 ${side.declared}，` +
            `在职 ${side.active} + 临时 ${side.temporary}`
        )
      }
    }
  }
  for (const group of insurance.groups) {
    if (!group.matched) {
      blockers.push(
        `「${group.label}」差额 ${group.difference}：申报 ${group.declared}，` +
          `在职 ${group.active} + 临时 ${group.temporary}`
      )
    }
  }

  // ⑥ 大额医疗标准：用申报文件反算一遍，标准变了必须先改设置，不能按旧标准静默算错。
  if (largeMedical.source === 'derived') {
    if (!largeMedical.rate) {
      blockers.push('临时人员工资表没有大额医疗列，而单位设置里的「大额医疗互助每人每月标准」是 0，无法推算')
    } else if (largeMedical.rateMatchesDeclaration === false) {
      blockers.push(
        `大额医疗标准对不上：设置里是每人每月 ${largeMedical.rate} 元，` +
          `而申报文件反算出 ${largeMedical.declaredUnitPrice} 元，请先核实并改设置`
      )
    }
  }

  // ⑦ 临时人员本月没有数据：缺依据不能显示核对通过。
  if (!temporary.found) {
    blockers.push(`${period} 还没有导入临时人员工资表；没有这份依据就拆不出在职金额`)
  }

  const passed = blockers.length === 0 && isReconcilePassed(insurance)
  const report: TemporaryPayrollReconcileReport = {
    period,
    passed,
    blockers,
    activeSource: active.source,
    activeHeadcount: active.headcount,
    temporaryPeopleCount: temporary.peopleCount,
    insurance,
    adjustments: partition.adjustments,
    unclassified,
    declarationPeriods: declaration.periods,
    housing: {
      activePersonal: active.housingPersonal,
      temporaryPersonal: temporary.personal.housing ?? 0,
      temporaryEmployer: temporary.employer.housing ?? 0,
      note: '社保申报文件不含公积金，需另取在职、临时各自的公积金汇缴依据分别核对'
    },
    tax: {
      activePersonalTax: active.personalTax,
      temporaryPersonalTax: temporary.personalTax,
      ...(active.personalTaxNote ? { note: active.personalTaxNote } : {})
    },
    largeMedical
  }

  if (temporary.found) {
    await saveReconcileSnapshot(temporary.periodId, report)
    await setTemporaryPayrollStatus(period, passed ? 'passed' : 'reconciling')
  }
  return report
}

/**
 * 生成前的同一道关卡。
 *
 * 界面和后台生成接口都必须经过它——这正是 9 月那张凭证能带着 61.10 的差额出门的原因：
 * 拦截只挂在界面上，接口自己没有防线。
 */
export async function assertTemporaryPayrollReconciled(
  period: string,
  declarationFilePath: string
): Promise<TemporaryPayrollReconcileReport> {
  const report = await runTemporaryPayrollReconcile(period, declarationFilePath)
  if (!report.passed) {
    throw new Error(`${period} 核对未通过，不能生成：${report.blockers.join('；')}`)
  }
  return report
}

/**
 * 大额医疗互助的临时侧金额。
 *
 * 这一项按人头收，个人与单位各一份、金额相同。临时人员工资表精简后不再逐人填，
 * 所以按「单位设置里的标准 × 参保人数」推算。**标准不写死在代码里**：它是该期该地的
 * 计费标准，会变；每次核对都拿申报文件反算一遍（申报大额金额 ÷ 缴费人数），
 * 对不上就拦住，让人先去改设置，而不是按旧标准算出一个看起来对的数。
 *
 * 表里确实填了金额时以填报值为准，不覆盖。
 */
function deriveLargeMedical(input: {
  rate: number
  declaration: DeclarationSummary
  reportedPersonal: number
  reportedEmployer: number
  headcount: number
}): LargeMedicalDerivation {
  const declared = input.declaration['medical-large']
  const declaredUnitPrice =
    declared && declared.headcount > 0
      ? Math.round((declared.personal / declared.headcount) * 100) / 100
      : undefined

  if (input.reportedPersonal !== 0 || input.reportedEmployer !== 0) {
    return {
      rate: input.rate,
      source: 'reported',
      headcount: input.headcount,
      derivedAmount: 0,
      declaredUnitPrice,
      rateMatchesDeclaration:
        declaredUnitPrice === undefined ? undefined : Math.abs(declaredUnitPrice - input.rate) < 0.005
    }
  }

  return {
    rate: input.rate,
    source: 'derived',
    headcount: input.headcount,
    derivedAmount: Math.round(input.rate * input.headcount * 100) / 100,
    declaredUnitPrice,
    rateMatchesDeclaration:
      declaredUnitPrice === undefined ? undefined : Math.abs(declaredUnitPrice - input.rate) < 0.005
  }
}

function buildActiveHeadcount(active: ActiveSideTotals): Record<string, number> {
  // 在职侧目前只有「在职总人数」这一个人数口径：三张表没有逐险种参保标记。
  // 逐险种拆细要等在职侧也有参保字段，不能凭金额是否为零去猜。
  return {
    'pension-institution': active.headcount,
    annuity: active.headcount,
    'medical-basic': active.headcount,
    'medical-large': active.headcount,
    unemployment: active.headcount,
    injury: active.headcount,
    maternity: active.headcount,
    housing: active.headcount
  }
}

async function saveReconcileSnapshot(periodId: number, report: TemporaryPayrollReconcileReport): Promise<void> {
  const database = await getDatabase()
  await run(
    database,
    `INSERT INTO temporary_payroll_reconciliations (period_id, passed, blocked_reason, result_json)
     VALUES (?, ?, ?, ?)`,
    [periodId, report.passed ? 1 : 0, report.blockers.join('；'), JSON.stringify(report)]
  )
}

export async function saveDeclarationRows(periodId: number, rows: readonly DeclarationParseRow[], period: string): Promise<void> {
  const database = await getDatabase()
  const partition = partitionDeclarationRows(rows, period)
  const classifiedBy = new Map<number, ClassifiedDeclarationRow & { partition: string }>()
  for (const row of partition.current) classifiedBy.set(row.rowIndex, { ...row, partition: 'current' })
  for (const row of partition.adjustments) classifiedBy.set(row.rowIndex, { ...row, partition: 'adjustment' })
  const failureBy = new Map(partition.unclassified.map((item) => [item.row.rowIndex, item.failure.reason]))

  await run(database, 'DELETE FROM temporary_payroll_declaration_rows WHERE period_id = ?', [periodId])
  for (const row of rows) {
    const classified = classifiedBy.get(row.rowIndex)
    await run(
      database,
      `INSERT INTO temporary_payroll_declaration_rows
         (period_id, row_index, source_sheet, unit_code, period_start, period_end, headcount, charge_type,
          project_name, item_name, contribution_wage, contribution_base, rate, payable_amount,
          reduction_amount, supplement_amount, offset_amount, actual_amount,
          classified_item, classified_side, classify_failure, partition)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        periodId,
        row.rowIndex,
        row.sourceSheet,
        row.unitCode,
        row.periodStart,
        row.periodEnd,
        row.headcount,
        row.chargeType,
        row.projectName,
        row.itemName,
        row.contributionWage,
        row.contributionBase,
        row.rate,
        row.payableAmount,
        row.reductionAmount,
        row.supplementAmount,
        row.offsetAmount,
        row.actualAmount,
        classified?.item ?? '',
        classified?.side ?? '',
        failureBy.get(row.rowIndex) ?? '',
        classified?.partition ?? 'unclassified'
      ]
    )
  }
}
