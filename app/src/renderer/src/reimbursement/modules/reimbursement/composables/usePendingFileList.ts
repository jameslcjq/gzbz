import { computed, ref, shallowRef } from 'vue'

export function usePendingFileList() {
  const pendingFiles = shallowRef<any[]>([])
  const pendingSelected = ref(new Set<string>())

  const pendingAllSelected = computed(() =>
    pendingFiles.value.length > 0 && pendingSelected.value.size === pendingFiles.value.length,
  )

  const pendingSomeSelected = computed(() =>
    pendingSelected.value.size > 0 && pendingSelected.value.size < pendingFiles.value.length,
  )

  function freezePendingFile(file: any) {
    return Object.freeze({ ...file })
  }

  function setPendingFiles(files: any[]) {
    pendingFiles.value = files.map(freezePendingFile)
  }

  function prependPendingFile(file: any) {
    pendingFiles.value = [freezePendingFile(file), ...pendingFiles.value]
  }

  function removePendingFile(filePath: string) {
    pendingFiles.value = pendingFiles.value.filter((file) => file.path !== filePath)
    const next = new Set(pendingSelected.value)
    next.delete(filePath)
    pendingSelected.value = next
  }

  function updatePendingFile(filePath: string, patch: Record<string, any>) {
    let updated: any = null
    pendingFiles.value = pendingFiles.value.map((file) => {
      if (file.path !== filePath) return file
      updated = freezePendingFile({ ...file, ...patch })
      return updated
    })
    return updated
  }

  function togglePendingSelect(filePath: string, checked: boolean) {
    const next = new Set(pendingSelected.value)
    if (checked) next.add(filePath)
    else next.delete(filePath)
    pendingSelected.value = next
  }

  function togglePendingSelectAll(checked: unknown) {
    pendingSelected.value = Boolean(checked)
      ? new Set(pendingFiles.value.map((file) => file.path))
      : new Set()
  }

  function clearPendingSelection() {
    pendingSelected.value = new Set()
  }

  return {
    pendingFiles,
    pendingSelected,
    pendingAllSelected,
    pendingSomeSelected,
    setPendingFiles,
    prependPendingFile,
    removePendingFile,
    updatePendingFile,
    togglePendingSelect,
    togglePendingSelectAll,
    clearPendingSelection,
  }
}
