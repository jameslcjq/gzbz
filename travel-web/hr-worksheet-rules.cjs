// Generated from shared/hrWorksheets.ts; do not edit.
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// app/src/shared/hrWorksheets.ts
var hrWorksheets_exports = {};
__export(hrWorksheets_exports, {
  derivedFields: () => derivedFields,
  financeFields: () => financeFields,
  hrDefinition: () => hrDefinition,
  hrEqual: () => hrEqual,
  hrObject: () => hrObject,
  hrTableNames: () => hrTableNames,
  hrTables: () => hrTables,
  hrValues: () => hrValues,
  parseHrExchange: () => parseHrExchange
});
module.exports = __toCommonJS(hrWorksheets_exports);

// docs/data/worksheets-retained.json
var worksheets_retained_default = [
  {
    name: "\u5728\u804C\u5DE5\u8D44",
    worksheetId: "68d1363b4b3cd60c8a8cc89b",
    fieldCount: 50,
    fields: [
      {
        fieldId: "670e3b3c391f693e985a0cbf",
        name: "\u5355\u4F4D\u7F16\u7801",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "670e3b3c391f693e985a0cc0",
        name: "\u5355\u4F4D\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "67a81cfa8d1d42d0db2efed1",
        name: "\u5DE5\u8D44\u7C7B\u522B\u7F16\u7801",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "67a81cfa8d1d42d0db2efed2",
        name: "\u5DE5\u8D44\u7C7B\u522B\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "67a81d9a8d1d42d0db2efedb",
        name: "\u4E1A\u52A1\u5E74\u5EA6",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace01",
        name: "\u6708\u4EFD",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace03",
        name: "\u59D3\u540D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "6652de35677544ef3658518a",
        name: "\u8BC1\u4EF6\u53F7\u7801",
        type: "\u8BC1\u4EF6",
        controlType: 7,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "67a81e1c8d1d42d0db2efee5",
        name: "\u5DE5\u8D44\u6279\u6B21\u7F16\u7801",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "67a81e2d8d1d42d0db2efee9",
        name: "\u5DE5\u8D44\u6279\u6B21\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "67a81e5d8d1d42d0db2efeed",
        name: "\u5185\u8BBE\u90E8\u95E8\u7F16\u7801",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "6652db461e574cbbbc9ace00",
        name: "\u5185\u8BBE\u90E8\u95E8\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "6652db461e574cbbbc9ace02",
        name: "\u90E8\u95E8\u5185\u5E8F\u53F7",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace05",
        name: "\u5C97\u4F4D\u5DE5\u8D44",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace06",
        name: "\u85AA\u7EA7\u5DE5\u8D44",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace07",
        name: "\u5C97\u4F4D\u6D25\u8D34",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace08",
        name: "\u751F\u6D3B\u8865\u8D34",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace09",
        name: "\u7EE9\u6548\u5DE5\u8D44",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace0a",
        name: "\u5DE5\u4F5C\u6027\u6D25\u8D34",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace0b",
        name: "\u6559\uFF08\u5DE5\uFF09\u9F84\u8865\u8D34",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace0c",
        name: "\u7279\u5C97\u6027\u6D25\u8865\u8D34",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace0d",
        name: "\u4EA4\u901A\u8D39",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace0e",
        name: "\u516C\u8F66\u8865\u8D34",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace0f",
        name: "\u4F4F\u623F\u8865\u8D34",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace10",
        name: "\u57FA\u7840\u7EE9\u6548\u5956",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace11",
        name: "\u8865\u53D1\u5DE5\u8D44",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace12",
        name: "\u8865\u6263\u5DE5\u8D44",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace13",
        name: "\u5176\u4ED6\u4E00",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace14",
        name: "\u5176\u4ED6\u4E8C",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace15",
        name: "\u5176\u4ED6\u4E09",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace16",
        name: "\u5F53\u6708\u4E2A\u4EBA\u6240\u5F97\u7A0E",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace17",
        name: "\u516C\u79EF\u91D1",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace18",
        name: "\u517B\u8001\u4FDD\u9669\u7F34\u8D39",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace19",
        name: "\u804C\u4E1A\u5E74\u91D1\u7F34\u8D39",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace1a",
        name: "\u533B\u7597\u4FDD\u9669",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace1b",
        name: "\u5931\u4E1A\u4FDD\u9669",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace1c",
        name: "\u652F\u51FA\u4E00",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace1d",
        name: "\u652F\u51FA\u4E8C",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace1e",
        name: "\u652F\u51FA\u4E09",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace1f",
        name: "\u4EE3\u6263\u5DE5\u8D44",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace20",
        name: "\u4EE3\u6263\u5408\u8BA1",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652db461e574cbbbc9ace21",
        name: "\u5B9E\u53D1\u5408\u8BA1",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "67a8201e8d1d42d0db2eff6a",
        name: "\u5907\u6CE8\u4E8C",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "67a8201e8d1d42d0db2eff6b",
        name: "\u5907\u6CE8\u4E09",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "6652db461e574cbbbc9ace22",
        name: "\u5907\u6CE8\u4E00",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "67a820898d1d42d0db2eff71",
        name: "\u5907\u6CE8",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "6652db461e574cbbbc9ace23",
        name: "\u5E94\u53D1\u5DE5\u8D44",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "67a820e88d1d42d0db2eff75",
        name: "\u652F\u51FA\u4E00\u5907\u6CE8",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "67a820e88d1d42d0db2eff76",
        name: "\u652F\u51FA\u4E8C\u5907\u6CE8",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "67a820e88d1d42d0db2eff77",
        name: "\u652F\u51FA\u4E09\u5907\u6CE8",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      }
    ],
    systemFields: [
      {
        fieldId: "rowid",
        alias: "(rowId)",
        name: "\u8BB0\u5F55ID",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "ownerid",
        alias: "(_owner)",
        name: "\u62E5\u6709\u8005",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "caid",
        alias: "(_createdBy)",
        name: "\u521B\u5EFA\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "ctime",
        alias: "(_createdAt)",
        name: "\u521B\u5EFA\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "utime",
        alias: "(_updatedAt)",
        name: "\u6700\u8FD1\u4FEE\u6539\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "uaid",
        alias: "(_updatedBy)",
        name: "\u6700\u8FD1\u4FEE\u6539\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfname",
        alias: "(_processName)",
        name: "\u6D41\u7A0B\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "wfcuaids",
        alias: "(_nodeAssignees)",
        name: "\u8282\u70B9\u8D1F\u8D23\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfcaid",
        alias: "(_initiatedBy)",
        name: "\u53D1\u8D77\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfctime",
        alias: "(_initiatedAt)",
        name: "\u53D1\u8D77\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfrtime",
        alias: "(_nodeStartedAt)",
        name: "\u8282\u70B9\u5F00\u59CB\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfcotime",
        alias: "(_approvalCompletedAt)",
        name: "\u5BA1\u6279\u5B8C\u6210\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfdtime",
        alias: "(_dueAt)",
        name: "\u622A\u6B62\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfftime",
        alias: "(_remainingTime)",
        name: "\u5269\u4F59\u65F6\u95F4",
        type: "\u516C\u5F0F\uFF08\u65E5\u671F\uFF09",
        controlType: 38
      },
      {
        fieldId: "wfstatus",
        alias: "(_processStatus)",
        name: "\u6D41\u7A0B\u72B6\u6001",
        type: "\u4E0B\u62C9",
        controlType: 11
      }
    ],
    views: [
      {
        viewId: "68d1363b4b3cd60c8a8cc8ba",
        name: "\u5168\u90E8",
        type: "\u8868\u683C"
      }
    ]
  },
  {
    name: "\u9000\u4F11\u5DE5\u8D44",
    worksheetId: "68d1363b4b3cd60c8a8cc89d",
    fieldCount: 20,
    fields: [
      {
        fieldId: "670e3b02391f693e985a0cb8",
        name: "\u5355\u4F4D\u7F16\u7801",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "670e3b02391f693e985a0cb9",
        name: "\u5355\u4F4D\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "68d1363b4b3cd60c8a8cc89d-new-\u5DE5\u8D44\u7C7B\u522B\u7F16\u7801",
        name: "\u5DE5\u8D44\u7C7B\u522B\u7F16\u7801",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "68d1363b4b3cd60c8a8cc89d-new-\u5DE5\u8D44\u7C7B\u522B\u540D\u79F0",
        name: "\u5DE5\u8D44\u7C7B\u522B\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "68d1363b4b3cd60c8a8cc89d-new-\u4E1A\u52A1\u5E74\u5EA6",
        name: "\u4E1A\u52A1\u5E74\u5EA6",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652ca2a1e574cbbbc9acda2",
        name: "\u6708\u4EFD",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652ca2a1e574cbbbc9acda3",
        name: "\u59D3\u540D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "6652ca5e677544ef36584ecf",
        name: "\u8BC1\u4EF6\u53F7\u7801",
        type: "\u8BC1\u4EF6",
        controlType: 7,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "68d1363b4b3cd60c8a8cc89d-new-\u5DE5\u8D44\u6279\u6B21",
        name: "\u5DE5\u8D44\u6279\u6B21\u7F16\u7801",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "68d1363b4b3cd60c8a8cc89d-new-\u5DE5\u8D44\u6279\u6B21\u540D\u79F0",
        name: "\u5DE5\u8D44\u6279\u6B21\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "68d1363b4b3cd60c8a8cc89d-new-\u5185\u8BBE\u90E8\u95E8\u7F16\u7801",
        name: "\u5185\u8BBE\u90E8\u95E8\u7F16\u7801",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "68d1363b4b3cd60c8a8cc89d-new-\u5185\u8BBE\u90E8\u95E8\u540D\u79F0",
        name: "\u5185\u8BBE\u90E8\u95E8\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "6652ca2a1e574cbbbc9acda5",
        name: "\u4F4F\u623F\u8865\u8D34",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652ca2a1e574cbbbc9acda6",
        name: "\u8865\u53D1\u5DE5\u8D44",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652ca2a1e574cbbbc9acda7",
        name: "\u5176\u4ED6\u4E00",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652ca2a1e574cbbbc9acda8",
        name: "\u5E94\u53D1\u5DE5\u8D44\u5C0F\u8BA1",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652ca2a1e574cbbbc9acda9",
        name: "\u4EE3\u6263\u5DE5\u8D44",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "6652ca2a1e574cbbbc9acdaa",
        name: "\u5B9E\u53D1\u5408\u8BA1",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "68d1363b4b3cd60c8a8cc89d-new-\u5907\u6CE8\u4E00",
        name: "\u5907\u6CE8\u4E00",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "68d1363b4b3cd60c8a8cc89d-new-\u5907\u6CE8",
        name: "\u5907\u6CE8",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      }
    ],
    systemFields: [
      {
        fieldId: "rowid",
        alias: "(rowId)",
        name: "\u8BB0\u5F55ID",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "ownerid",
        alias: "(_owner)",
        name: "\u62E5\u6709\u8005",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "caid",
        alias: "(_createdBy)",
        name: "\u521B\u5EFA\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "ctime",
        alias: "(_createdAt)",
        name: "\u521B\u5EFA\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "utime",
        alias: "(_updatedAt)",
        name: "\u6700\u8FD1\u4FEE\u6539\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "uaid",
        alias: "(_updatedBy)",
        name: "\u6700\u8FD1\u4FEE\u6539\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfname",
        alias: "(_processName)",
        name: "\u6D41\u7A0B\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "wfcuaids",
        alias: "(_nodeAssignees)",
        name: "\u8282\u70B9\u8D1F\u8D23\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfcaid",
        alias: "(_initiatedBy)",
        name: "\u53D1\u8D77\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfctime",
        alias: "(_initiatedAt)",
        name: "\u53D1\u8D77\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfrtime",
        alias: "(_nodeStartedAt)",
        name: "\u8282\u70B9\u5F00\u59CB\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfcotime",
        alias: "(_approvalCompletedAt)",
        name: "\u5BA1\u6279\u5B8C\u6210\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfdtime",
        alias: "(_dueAt)",
        name: "\u622A\u6B62\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfftime",
        alias: "(_remainingTime)",
        name: "\u5269\u4F59\u65F6\u95F4",
        type: "\u516C\u5F0F\uFF08\u65E5\u671F\uFF09",
        controlType: 38
      },
      {
        fieldId: "wfstatus",
        alias: "(_processStatus)",
        name: "\u6D41\u7A0B\u72B6\u6001",
        type: "\u4E0B\u62C9",
        controlType: 11
      }
    ],
    views: [
      {
        viewId: "68d1363b4b3cd60c8a8cc8b8",
        name: "\u5168\u90E8",
        type: "\u8868\u683C"
      }
    ]
  },
  {
    name: "\u5176\u4ED6\u5DE5\u8D44",
    worksheetId: "68d38e10a70778463f3eb9a8",
    fieldCount: 20,
    fields: [
      {
        fieldId: "other-integrated-0",
        name: "\u5355\u4F4D\u7F16\u7801",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "other-integrated-1",
        name: "\u5355\u4F4D\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "other-integrated-2",
        name: "\u5DE5\u8D44\u7C7B\u522B\u7F16\u7801",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "other-integrated-3",
        name: "\u5DE5\u8D44\u7C7B\u522B\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "other-integrated-4",
        name: "\u4E1A\u52A1\u5E74\u5EA6",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "other-integrated-5",
        name: "\u6708\u4EFD",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "other-integrated-6",
        name: "\u59D3\u540D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "other-integrated-7",
        name: "\u8BC1\u4EF6\u53F7\u7801",
        type: "\u8BC1\u4EF6",
        controlType: 7,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "other-integrated-8",
        name: "\u5DE5\u8D44\u6279\u6B21\u7F16\u7801",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "other-integrated-9",
        name: "\u5DE5\u8D44\u6279\u6B21\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "other-integrated-a",
        name: "\u5185\u8BBE\u90E8\u95E8\u7F16\u7801",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "other-integrated-b",
        name: "\u5185\u8BBE\u90E8\u95E8\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "other-integrated-c",
        name: "\u4F4F\u623F\u8865\u8D34",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "other-integrated-d",
        name: "\u8865\u53D1\u5DE5\u8D44",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "other-integrated-e",
        name: "\u5176\u4ED6\u4E00",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "other-integrated-f",
        name: "\u5E94\u53D1\u5DE5\u8D44\u5C0F\u8BA1",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "other-integrated-g",
        name: "\u4EE3\u6263\u5DE5\u8D44",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "other-integrated-h",
        name: "\u5B9E\u53D1\u5408\u8BA1",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "other-integrated-i",
        name: "\u5907\u6CE8\u4E00",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "other-integrated-j",
        name: "\u5907\u6CE8",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "system_personnel_status_68d38e10a70778463f3eb9a8",
        name: "\u4EBA\u5458\u72B6\u6001",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u7CFB\u7EDF\u81EA\u52A8\u5B57\u6BB5\uFF1A\u5BFC\u5165\u65F6\u6309\u5728\u804C\u5DE5\u8D44/\u9000\u4F11\u5DE5\u8D44\u6BD4\u5BF9\u751F\u6210",
        hidden: true,
        displayOrder: 20
      }
    ],
    systemFields: [
      {
        fieldId: "rowid",
        alias: "(rowId)",
        name: "\u8BB0\u5F55ID",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "ownerid",
        alias: "(_owner)",
        name: "\u62E5\u6709\u8005",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "caid",
        alias: "(_createdBy)",
        name: "\u521B\u5EFA\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "ctime",
        alias: "(_createdAt)",
        name: "\u521B\u5EFA\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "utime",
        alias: "(_updatedAt)",
        name: "\u6700\u8FD1\u4FEE\u6539\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "uaid",
        alias: "(_updatedBy)",
        name: "\u6700\u8FD1\u4FEE\u6539\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfname",
        alias: "(_processName)",
        name: "\u6D41\u7A0B\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "wfcuaids",
        alias: "(_nodeAssignees)",
        name: "\u8282\u70B9\u8D1F\u8D23\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfcaid",
        alias: "(_initiatedBy)",
        name: "\u53D1\u8D77\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfctime",
        alias: "(_initiatedAt)",
        name: "\u53D1\u8D77\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfrtime",
        alias: "(_nodeStartedAt)",
        name: "\u8282\u70B9\u5F00\u59CB\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfcotime",
        alias: "(_approvalCompletedAt)",
        name: "\u5BA1\u6279\u5B8C\u6210\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfdtime",
        alias: "(_dueAt)",
        name: "\u622A\u6B62\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfftime",
        alias: "(_remainingTime)",
        name: "\u5269\u4F59\u65F6\u95F4",
        type: "\u516C\u5F0F\uFF08\u65E5\u671F\uFF09",
        controlType: 38
      },
      {
        fieldId: "wfstatus",
        alias: "(_processStatus)",
        name: "\u6D41\u7A0B\u72B6\u6001",
        type: "\u4E0B\u62C9",
        controlType: 11
      }
    ],
    views: [
      {
        viewId: "68d38e10a70778463f3eb9a9",
        name: "\u5168\u90E8",
        type: "\u8868\u683C"
      }
    ]
  },
  {
    name: "\u7EE9\u6548\u5DE5\u8D44",
    worksheetId: "68d1363b4b3cd60c8a8cc895",
    fieldCount: 10,
    fields: [
      {
        fieldId: "67b410c5b60c15bf83b236d1",
        name: "\u5E8F\u53F7",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "67b410c5b60c15bf83b236d2",
        name: "\u59D3\u540D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "67b411f98d1d42d0db2f122f",
        name: "\u8EAB\u4EFD\u8BC1\u53F7",
        type: "\u8BC1\u4EF6",
        controlType: 7,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "67b410c5b60c15bf83b236d3",
        name: "\u5956\u52B1\u6027\u7EE9\u6548\u5DE5\u8D44",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "67b410c5b60c15bf83b236d4",
        name: "\u73ED\u4E3B\u4EFB\u6D25\u8D34",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "67b410c5b60c15bf83b236d5",
        name: "\u5408\u8BA1",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "67b410c5b60c15bf83b236d6",
        name: "\u5907\u6CE8",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "67b410c5b60c15bf83b236d7",
        name: "\u6587\u672C",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "67b410c5b60c15bf83b236d8",
        name: "\u6587\u672C",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "67b410c5b60c15bf83b236d9",
        name: "\u6587\u672C",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "system_personnel_status_68d1363b4b3cd60c8a8cc895",
        name: "\u4EBA\u5458\u72B6\u6001",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u7CFB\u7EDF\u81EA\u52A8\u5B57\u6BB5\uFF1A\u5BFC\u5165\u65F6\u6309\u5728\u804C\u5DE5\u8D44/\u9000\u4F11\u5DE5\u8D44\u6BD4\u5BF9\u751F\u6210",
        hidden: true,
        displayOrder: 10
      }
    ],
    systemFields: [
      {
        fieldId: "rowid",
        alias: "(rowId)",
        name: "\u8BB0\u5F55ID",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "ownerid",
        alias: "(_owner)",
        name: "\u62E5\u6709\u8005",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "caid",
        alias: "(_createdBy)",
        name: "\u521B\u5EFA\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "ctime",
        alias: "(_createdAt)",
        name: "\u521B\u5EFA\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "utime",
        alias: "(_updatedAt)",
        name: "\u6700\u8FD1\u4FEE\u6539\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "uaid",
        alias: "(_updatedBy)",
        name: "\u6700\u8FD1\u4FEE\u6539\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfname",
        alias: "(_processName)",
        name: "\u6D41\u7A0B\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "wfcuaids",
        alias: "(_nodeAssignees)",
        name: "\u8282\u70B9\u8D1F\u8D23\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfcaid",
        alias: "(_initiatedBy)",
        name: "\u53D1\u8D77\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfctime",
        alias: "(_initiatedAt)",
        name: "\u53D1\u8D77\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfrtime",
        alias: "(_nodeStartedAt)",
        name: "\u8282\u70B9\u5F00\u59CB\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfcotime",
        alias: "(_approvalCompletedAt)",
        name: "\u5BA1\u6279\u5B8C\u6210\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfdtime",
        alias: "(_dueAt)",
        name: "\u622A\u6B62\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfftime",
        alias: "(_remainingTime)",
        name: "\u5269\u4F59\u65F6\u95F4",
        type: "\u516C\u5F0F\uFF08\u65E5\u671F\uFF09",
        controlType: 38
      },
      {
        fieldId: "wfstatus",
        alias: "(_processStatus)",
        name: "\u6D41\u7A0B\u72B6\u6001",
        type: "\u4E0B\u62C9",
        controlType: 11
      }
    ],
    views: [
      {
        viewId: "68d1363b4b3cd60c8a8cc8c1",
        name: "\u5168\u90E8",
        type: "\u8868\u683C"
      }
    ]
  },
  {
    name: "\u4E61\u9547\u8865\u8D34",
    worksheetId: "68d1363b4b3cd60c8a8cc8a0",
    fieldCount: 13,
    fields: [
      {
        fieldId: "township_subsidy_seq",
        name: "\u5E8F\u53F7",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double number"
      },
      {
        fieldId: "township_subsidy_unit",
        name: "\u5355\u4F4D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String text"
      },
      {
        fieldId: "township_subsidy_name",
        name: "\u59D3\u540D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String text"
      },
      {
        fieldId: "township_subsidy_work_time",
        name: "\u5DE5\u4F5C\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String text"
      },
      {
        fieldId: "township_subsidy_leave_or_borrowed",
        name: "\u662F\u5426\u4E8B\uFF08\u75C5\uFF09\u5047\u6216\u501F\u8C03",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String text"
      },
      {
        fieldId: "township_subsidy_leave_duration",
        name: "\u79BB\u5F00\u4E61\u9547\u5DE5\u4F5C\u5C97\u4F4D\u65F6\u957F",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double number"
      },
      {
        fieldId: "township_subsidy_work_years",
        name: "\u5DE5\u9F84",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double number"
      },
      {
        fieldId: "township_subsidy_township_years",
        name: "\u4E61\u9547\u5DE5\u4F5C\u5E74\u9650",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double number"
      },
      {
        fieldId: "township_subsidy_new_standard",
        name: "\u65B0\u6807\u51C6",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double number"
      },
      {
        fieldId: "township_subsidy_old_standard",
        name: "\u539F\u6807\u51C6",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double number"
      },
      {
        fieldId: "township_subsidy_effective_time",
        name: "\u6267\u884C\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String text"
      },
      {
        fieldId: "township_subsidy_id_card",
        name: "\u8EAB\u4EFD\u8BC1\u53F7",
        type: "\u8BC1\u4EF6",
        controlType: 7,
        desc: "String text"
      },
      {
        fieldId: "township_subsidy_remark",
        name: "\u5907\u6CE8",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String text"
      },
      {
        fieldId: "system_personnel_status_68d1363b4b3cd60c8a8cc8a0",
        name: "\u4EBA\u5458\u72B6\u6001",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u7CFB\u7EDF\u81EA\u52A8\u5B57\u6BB5\uFF1A\u5BFC\u5165\u65F6\u6309\u5728\u804C\u5DE5\u8D44/\u9000\u4F11\u5DE5\u8D44\u6BD4\u5BF9\u751F\u6210",
        hidden: true,
        displayOrder: 13
      }
    ],
    systemFields: [
      {
        fieldId: "rowid",
        alias: "(rowId)",
        name: "\u8BB0\u5F55ID",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "ownerid",
        alias: "(_owner)",
        name: "\u62E5\u6709\u8005",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "caid",
        alias: "(_createdBy)",
        name: "\u521B\u5EFA\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "ctime",
        alias: "(_createdAt)",
        name: "\u521B\u5EFA\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "utime",
        alias: "(_updatedAt)",
        name: "\u6700\u8FD1\u4FEE\u6539\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "uaid",
        alias: "(_updatedBy)",
        name: "\u6700\u8FD1\u4FEE\u6539\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfname",
        alias: "(_processName)",
        name: "\u6D41\u7A0B\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "wfcuaids",
        alias: "(_nodeAssignees)",
        name: "\u8282\u70B9\u8D1F\u8D23\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfcaid",
        alias: "(_initiatedBy)",
        name: "\u53D1\u8D77\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfctime",
        alias: "(_initiatedAt)",
        name: "\u53D1\u8D77\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfrtime",
        alias: "(_nodeStartedAt)",
        name: "\u8282\u70B9\u5F00\u59CB\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfcotime",
        alias: "(_approvalCompletedAt)",
        name: "\u5BA1\u6279\u5B8C\u6210\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfdtime",
        alias: "(_dueAt)",
        name: "\u622A\u6B62\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfftime",
        alias: "(_remainingTime)",
        name: "\u5269\u4F59\u65F6\u95F4",
        type: "\u516C\u5F0F\uFF08\u65E5\u671F\uFF09",
        controlType: 38
      },
      {
        fieldId: "wfstatus",
        alias: "(_processStatus)",
        name: "\u6D41\u7A0B\u72B6\u6001",
        type: "\u4E0B\u62C9",
        controlType: 11
      }
    ],
    views: [
      {
        viewId: "68d1363b4b3cd60c8a8cc8b3",
        name: "\u5168\u90E8",
        type: "\u8868\u683C"
      },
      {
        viewId: "68d1363b4b3cd60c8a8cc8b4",
        name: "\u5F53\u5E74\u5E94\u8C03\u6574",
        type: "\u8868\u683C"
      },
      {
        viewId: "68d1363b4b3cd60c8a8cc8b5",
        name: "\u5168\u90E8-\u590D\u5236",
        type: "\u8868\u683C"
      }
    ]
  },
  {
    name: "\u5C97\u4F4D\u5DE5\u8D44\u5BF9\u7167",
    worksheetId: "68d1363b4b3cd60c8a8cc8a1",
    fieldCount: 8,
    fields: [
      {
        fieldId: "63fa1accac2db6c2f26011e1",
        name: "\u91D1\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09",
        hidden: false,
        displayOrder: 0
      },
      {
        fieldId: "63fa03b9ac2db6c2f2600e8c",
        name: "\u7EA7\u522B",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 1
      },
      {
        fieldId: "63fa03b9ac2db6c2f2600e8d",
        name: "\u5DE5\u8D44\u7C7B\u522B",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 2
      },
      {
        fieldId: "63fa03b9ac2db6c2f2600e8e",
        name: "\u4E8B\u4E1A\u4EBA\u5458\u5C97\u4F4D\u5DE5\u8D44\u7EA7\u522B",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 3
      },
      {
        fieldId: "63fa183dac2db6c2f26010c8",
        name: "\u804C\u79F0\u7C7B\u522B",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 4
      },
      {
        fieldId: "66fe3854ee63cdaab0920116",
        name: "\u5C97\u4F4D\u5DE5\u8D44\u7EA7\u522B",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 5
      },
      {
        fieldId: "67b1f1b18d1d42d0db2f01a3",
        name: "\u6267\u884C\u57FA\u672C\u5DE5\u8D44\u5BF9\u5E94\u5C97\u4F4D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 6
      },
      {
        fieldId: "68d1363b4b3c_1777992139884_0",
        name: "\u804C\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String text",
        hidden: false,
        displayOrder: 7
      }
    ],
    systemFields: [
      {
        fieldId: "rowid",
        alias: "(rowId)",
        name: "\u8BB0\u5F55ID",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "ownerid",
        alias: "(_owner)",
        name: "\u62E5\u6709\u8005",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "caid",
        alias: "(_createdBy)",
        name: "\u521B\u5EFA\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "ctime",
        alias: "(_createdAt)",
        name: "\u521B\u5EFA\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "utime",
        alias: "(_updatedAt)",
        name: "\u6700\u8FD1\u4FEE\u6539\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "uaid",
        alias: "(_updatedBy)",
        name: "\u6700\u8FD1\u4FEE\u6539\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfname",
        alias: "(_processName)",
        name: "\u6D41\u7A0B\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "wfcuaids",
        alias: "(_nodeAssignees)",
        name: "\u8282\u70B9\u8D1F\u8D23\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfcaid",
        alias: "(_initiatedBy)",
        name: "\u53D1\u8D77\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfctime",
        alias: "(_initiatedAt)",
        name: "\u53D1\u8D77\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfrtime",
        alias: "(_nodeStartedAt)",
        name: "\u8282\u70B9\u5F00\u59CB\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfcotime",
        alias: "(_approvalCompletedAt)",
        name: "\u5BA1\u6279\u5B8C\u6210\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfdtime",
        alias: "(_dueAt)",
        name: "\u622A\u6B62\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfftime",
        alias: "(_remainingTime)",
        name: "\u5269\u4F59\u65F6\u95F4",
        type: "\u516C\u5F0F\uFF08\u65E5\u671F\uFF09",
        controlType: 38
      },
      {
        fieldId: "wfstatus",
        alias: "(_processStatus)",
        name: "\u6D41\u7A0B\u72B6\u6001",
        type: "\u4E0B\u62C9",
        controlType: 11
      }
    ],
    views: [
      {
        viewId: "68d1363b4b3cd60c8a8cc8b2",
        name: "\u5168\u90E8",
        type: "\u8868\u683C"
      }
    ]
  },
  {
    name: "\u85AA\u7EA7\u5DE5\u8D44\u5BF9\u7167",
    worksheetId: "68d1363b4b3cd60c8a8cc8a2",
    fieldCount: 4,
    fields: [
      {
        fieldId: "63fa05bcac2db6c2f2600e99",
        name: "\u85AA\u7EA7\u7EA7\u522B",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "63fa0662ac2db6c2f2600ea9",
        name: "\u85AA\u7EA7\u5DE5\u8D44",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "66fe364bee63cdaab092010e",
        name: "\u5DE5\u8D44\u85AA\u7EA7",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "66ff69c0ee63cdaab09221f3",
        name: "\u85AA\u7EA7",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      }
    ],
    systemFields: [
      {
        fieldId: "rowid",
        alias: "(rowId)",
        name: "\u8BB0\u5F55ID",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "ownerid",
        alias: "(_owner)",
        name: "\u62E5\u6709\u8005",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "caid",
        alias: "(_createdBy)",
        name: "\u521B\u5EFA\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "ctime",
        alias: "(_createdAt)",
        name: "\u521B\u5EFA\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "utime",
        alias: "(_updatedAt)",
        name: "\u6700\u8FD1\u4FEE\u6539\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "uaid",
        alias: "(_updatedBy)",
        name: "\u6700\u8FD1\u4FEE\u6539\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfname",
        alias: "(_processName)",
        name: "\u6D41\u7A0B\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "wfcuaids",
        alias: "(_nodeAssignees)",
        name: "\u8282\u70B9\u8D1F\u8D23\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfcaid",
        alias: "(_initiatedBy)",
        name: "\u53D1\u8D77\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfctime",
        alias: "(_initiatedAt)",
        name: "\u53D1\u8D77\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfrtime",
        alias: "(_nodeStartedAt)",
        name: "\u8282\u70B9\u5F00\u59CB\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfcotime",
        alias: "(_approvalCompletedAt)",
        name: "\u5BA1\u6279\u5B8C\u6210\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfdtime",
        alias: "(_dueAt)",
        name: "\u622A\u6B62\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfftime",
        alias: "(_remainingTime)",
        name: "\u5269\u4F59\u65F6\u95F4",
        type: "\u516C\u5F0F\uFF08\u65E5\u671F\uFF09",
        controlType: 38
      },
      {
        fieldId: "wfstatus",
        alias: "(_processStatus)",
        name: "\u6D41\u7A0B\u72B6\u6001",
        type: "\u4E0B\u62C9",
        controlType: 11
      }
    ],
    views: [
      {
        viewId: "68d1363b4b3cd60c8a8cc8b1",
        name: "\u5168\u90E8",
        type: "\u8868\u683C"
      }
    ]
  },
  {
    name: "\u4E61\u9547\u5DE5\u4F5C\u5E74\u9650\u5BF9\u7167",
    worksheetId: "68d1363b4b3cd60c8a8cc894",
    fieldCount: 2,
    fields: [
      {
        fieldId: "67b441168d1d42d0db2f256c",
        name: "\u91D1\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "67b441168d1d42d0db2f256d",
        name: "\u4E61\u9547\u5DE5\u4F5C\u5E74\u9650",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      }
    ],
    systemFields: [
      {
        fieldId: "rowid",
        alias: "(rowId)",
        name: "\u8BB0\u5F55ID",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "ownerid",
        alias: "(_owner)",
        name: "\u62E5\u6709\u8005",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "caid",
        alias: "(_createdBy)",
        name: "\u521B\u5EFA\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "ctime",
        alias: "(_createdAt)",
        name: "\u521B\u5EFA\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "utime",
        alias: "(_updatedAt)",
        name: "\u6700\u8FD1\u4FEE\u6539\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "uaid",
        alias: "(_updatedBy)",
        name: "\u6700\u8FD1\u4FEE\u6539\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfname",
        alias: "(_processName)",
        name: "\u6D41\u7A0B\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "wfcuaids",
        alias: "(_nodeAssignees)",
        name: "\u8282\u70B9\u8D1F\u8D23\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfcaid",
        alias: "(_initiatedBy)",
        name: "\u53D1\u8D77\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfctime",
        alias: "(_initiatedAt)",
        name: "\u53D1\u8D77\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfrtime",
        alias: "(_nodeStartedAt)",
        name: "\u8282\u70B9\u5F00\u59CB\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfcotime",
        alias: "(_approvalCompletedAt)",
        name: "\u5BA1\u6279\u5B8C\u6210\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfdtime",
        alias: "(_dueAt)",
        name: "\u622A\u6B62\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfftime",
        alias: "(_remainingTime)",
        name: "\u5269\u4F59\u65F6\u95F4",
        type: "\u516C\u5F0F\uFF08\u65E5\u671F\uFF09",
        controlType: 38
      },
      {
        fieldId: "wfstatus",
        alias: "(_processStatus)",
        name: "\u6D41\u7A0B\u72B6\u6001",
        type: "\u4E0B\u62C9",
        controlType: 11
      }
    ],
    views: [
      {
        viewId: "68d1363b4b3cd60c8a8cc8c2",
        name: "\u5168\u90E8",
        type: "\u8868\u683C"
      }
    ]
  },
  {
    name: "\u5B66\u6821\u5BF9\u7167\u8868",
    worksheetId: "local-school-lookup",
    fieldCount: 5,
    fields: [
      {
        fieldId: "local-school-lookup-budget-code",
        name: "\u5355\u4F4D\u9884\u7B97\u7F16\u7801",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 0
      },
      {
        fieldId: "local-school-lookup-unit-name",
        name: "\u5355\u4F4D\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 1
      },
      {
        fieldId: "local-school-lookup-stage",
        name: "\u5B66\u6BB5",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 2
      },
      {
        fieldId: "local-school-lookup-agreement-no",
        name: "\u534F\u8BAE\u53F7",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 3
      },
      {
        fieldId: "local-school-lookup-function-code",
        name: "\u529F\u80FD\u79D1\u76EE",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 4
      }
    ],
    views: [
      {
        viewId: "local-school-lookup-all",
        name: "\u5168\u90E8",
        type: "\u8868\u683C"
      }
    ]
  },
  {
    name: "\u4EBA\u5458\u660E\u7EC6\u5BFC\u51FA",
    worksheetId: "68d1363b4b3cd60c8a8cc89a",
    fieldCount: 8,
    fields: [
      {
        fieldId: "668ca310c6435af5ab266530",
        name: "\u59D3\u540D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "668ca3443d5be2e8b2b6d04d",
        name: "\u8BC1\u4EF6\u53F7\u7801",
        type: "\u8BC1\u4EF6",
        controlType: 7,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "668ca310c6435af5ab266532",
        name: "\u5F85\u9047\u7C7B\u522B",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "668ca310c6435af5ab266533",
        name: "\u5F85\u9047\u6807\u51C6",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "668ca310c6435af5ab266534",
        name: "\u8D39\u6B3E\u6240\u5C5E\u671F",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "668ca310c6435af5ab266535",
        name: "\u8865(\u6263)\u53D1\u91D1\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "668ca310c6435af5ab266536",
        name: "\u5B9E\u53D1\u91D1\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "668ca310c6435af5ab266537",
        name: "\u652F\u4ED8\u6807\u5FD7",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "system_personnel_status_68d1363b4b3cd60c8a8cc89a",
        name: "\u4EBA\u5458\u72B6\u6001",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u7CFB\u7EDF\u81EA\u52A8\u5B57\u6BB5\uFF1A\u5BFC\u5165\u65F6\u6309\u5728\u804C\u5DE5\u8D44/\u9000\u4F11\u5DE5\u8D44\u6BD4\u5BF9\u751F\u6210",
        hidden: true,
        displayOrder: 8
      }
    ],
    systemFields: [
      {
        fieldId: "rowid",
        alias: "(rowId)",
        name: "\u8BB0\u5F55ID",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "ownerid",
        alias: "(_owner)",
        name: "\u62E5\u6709\u8005",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "caid",
        alias: "(_createdBy)",
        name: "\u521B\u5EFA\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "ctime",
        alias: "(_createdAt)",
        name: "\u521B\u5EFA\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "utime",
        alias: "(_updatedAt)",
        name: "\u6700\u8FD1\u4FEE\u6539\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "uaid",
        alias: "(_updatedBy)",
        name: "\u6700\u8FD1\u4FEE\u6539\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfname",
        alias: "(_processName)",
        name: "\u6D41\u7A0B\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "wfcuaids",
        alias: "(_nodeAssignees)",
        name: "\u8282\u70B9\u8D1F\u8D23\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfcaid",
        alias: "(_initiatedBy)",
        name: "\u53D1\u8D77\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfctime",
        alias: "(_initiatedAt)",
        name: "\u53D1\u8D77\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfrtime",
        alias: "(_nodeStartedAt)",
        name: "\u8282\u70B9\u5F00\u59CB\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfcotime",
        alias: "(_approvalCompletedAt)",
        name: "\u5BA1\u6279\u5B8C\u6210\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfdtime",
        alias: "(_dueAt)",
        name: "\u622A\u6B62\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfftime",
        alias: "(_remainingTime)",
        name: "\u5269\u4F59\u65F6\u95F4",
        type: "\u516C\u5F0F\uFF08\u65E5\u671F\uFF09",
        controlType: 38
      },
      {
        fieldId: "wfstatus",
        alias: "(_processStatus)",
        name: "\u6D41\u7A0B\u72B6\u6001",
        type: "\u4E0B\u62C9",
        controlType: 11
      }
    ],
    views: [
      {
        viewId: "68d1363b4b3cd60c8a8cc8bb",
        name: "\u5168\u90E8",
        type: "\u8868\u683C"
      }
    ]
  },
  {
    name: "\u65B0\u623F\u8865",
    worksheetId: "68d1363b4b3cd60c8a8cc898",
    fieldCount: 10,
    fields: [
      {
        fieldId: "668bc6980e40e999feb9271f",
        name: "\u59D3\u540D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "668bc6eed207c95aa60a06cb",
        name: "\u8BC1\u4EF6\u53F7\u7801",
        type: "\u8BC1\u4EF6",
        controlType: 7,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "668bc6980e40e999feb92721",
        name: "\u9000\u4F11\u63D0\u79DF\u8865\u8D34",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "new_housing_unit_name",
        name: "\u5355\u4F4D\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String text"
      },
      {
        fieldId: "new_housing_previous_december",
        name: "\u4E0A\u5E7412\u6708\u623F\u8865",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "\u5E74\u5EA6\u6838\u7B97\u57FA\u6570\uFF1A\u53D6\u4E0A\u5E7412\u6708\u5386\u53F2\u5DE5\u8D44\u91CC\u7684\u4F4F\u623F\u8865\u8D34"
      },
      {
        fieldId: "new_housing_pension",
        name: "\u57FA\u672C\u517B\u8001\u91D1",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "\u4EBA\u5458\u660E\u7EC6\u5BFC\u51FA\u4E2D\u5F85\u9047\u7C7B\u522B\u4E3A\u57FA\u672C\u517B\u8001\u91D1\u7684\u5F85\u9047\u6807\u51C6"
      },
      {
        fieldId: "new_housing_pension_period",
        name: "\u517B\u8001\u91D1\u6240\u5C5E\u671F",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u57FA\u672C\u517B\u8001\u91D1\u53D6\u6570\u7684\u8D39\u6B3E\u6240\u5C5E\u671F"
      },
      {
        fieldId: "new_housing_before",
        name: "\u8C03\u6574\u524D\u623F\u8865",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "\u6838\u7B97\u65F6\u9000\u4F11\u5DE5\u8D44\u7684\u5F53\u524D\u4F4F\u623F\u8865\u8D34\uFF1B\u6267\u884C\u65F6\u636E\u6B64\u5224\u65AD\u662F\u5426\u88AB\u6539\u8FC7"
      },
      {
        fieldId: "new_housing_difference",
        name: "\u6708\u5DEE\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "\u9000\u4F11\u63D0\u79DF\u8865\u8D34\u51CF\u8C03\u6574\u524D\u623F\u8865"
      },
      {
        fieldId: "new_housing_calc_period",
        name: "\u6838\u7B97\u671F\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u6838\u7B97\u65F6\u4E09\u5F20\u5DE5\u8D44\u8868\u6240\u5728\u6708\u4EFD\uFF08YYYY-MM\uFF09\uFF1B\u6267\u884C\u65F6\u5FC5\u987B\u4E00\u81F4"
      },
      {
        fieldId: "system_personnel_status_68d1363b4b3cd60c8a8cc898",
        name: "\u4EBA\u5458\u72B6\u6001",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u7CFB\u7EDF\u81EA\u52A8\u5B57\u6BB5\uFF1A\u5BFC\u5165\u65F6\u6309\u5728\u804C\u5DE5\u8D44/\u9000\u4F11\u5DE5\u8D44\u6BD4\u5BF9\u751F\u6210",
        hidden: true,
        displayOrder: 4
      }
    ],
    systemFields: [
      {
        fieldId: "rowid",
        alias: "(rowId)",
        name: "\u8BB0\u5F55ID",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "ownerid",
        alias: "(_owner)",
        name: "\u62E5\u6709\u8005",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "caid",
        alias: "(_createdBy)",
        name: "\u521B\u5EFA\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "ctime",
        alias: "(_createdAt)",
        name: "\u521B\u5EFA\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "utime",
        alias: "(_updatedAt)",
        name: "\u6700\u8FD1\u4FEE\u6539\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "uaid",
        alias: "(_updatedBy)",
        name: "\u6700\u8FD1\u4FEE\u6539\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfname",
        alias: "(_processName)",
        name: "\u6D41\u7A0B\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "wfcuaids",
        alias: "(_nodeAssignees)",
        name: "\u8282\u70B9\u8D1F\u8D23\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfcaid",
        alias: "(_initiatedBy)",
        name: "\u53D1\u8D77\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfctime",
        alias: "(_initiatedAt)",
        name: "\u53D1\u8D77\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfrtime",
        alias: "(_nodeStartedAt)",
        name: "\u8282\u70B9\u5F00\u59CB\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfcotime",
        alias: "(_approvalCompletedAt)",
        name: "\u5BA1\u6279\u5B8C\u6210\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfdtime",
        alias: "(_dueAt)",
        name: "\u622A\u6B62\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfftime",
        alias: "(_remainingTime)",
        name: "\u5269\u4F59\u65F6\u95F4",
        type: "\u516C\u5F0F\uFF08\u65E5\u671F\uFF09",
        controlType: 38
      },
      {
        fieldId: "wfstatus",
        alias: "(_processStatus)",
        name: "\u6D41\u7A0B\u72B6\u6001",
        type: "\u4E0B\u62C9",
        controlType: 11
      }
    ],
    views: [
      {
        viewId: "68d1363b4b3cd60c8a8cc8bd",
        name: "\u5168\u90E8",
        type: "\u8868\u683C"
      }
    ]
  },
  {
    name: "\u5728\u7F16\u6559\u804C\u5DE5\u57FA\u672C\u4FE1\u606F",
    worksheetId: "local-hr-detail",
    fieldCount: 29,
    fields: [
      {
        fieldId: "local-hrd-0",
        name: "\u5E8F\u53F7",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "local-hrd-1",
        name: "\u5355\u4F4D\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-2",
        name: "\u59D3\u540D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-3",
        name: "\u6027\u522B",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-4",
        name: "\u8EAB\u4EFD\u8BC1\u53F7\u7801",
        type: "\u8BC1\u4EF6",
        controlType: 7,
        desc: "Identity \u8BC1\u4EF6\u53F7"
      },
      {
        fieldId: "local-hrd-5",
        name: "\u6C11\u65CF",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-6",
        name: "\u7C4D\u8D2F",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-7",
        name: "\u653F\u6CBB\u9762\u8C8C",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-8",
        name: "\u5165\u515A\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-9",
        name: "\u51FA\u751F\u65E5\u671F",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-a",
        name: "\u8054\u7CFB\u7535\u8BDD",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-b",
        name: "\u73B0\u4F4F\u5740",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-c",
        name: "\u4EBA\u5458\u6027\u8D28",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-d",
        name: "\u672C\u53BF\u5165\u7F16\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-e",
        name: "\u804C\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-f",
        name: "\u804C\u79F0\u5B66\u79D1",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-10",
        name: "\u804C\u79F0\u83B7\u5F97\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-11",
        name: "\u5C97\u4F4D\u804C\u52A1",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-12",
        name: "\u4EFB\u547D\u5355\u4F4D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-13",
        name: "\u6279\u590D\u6587\u53F7",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-14",
        name: "\u5728\u73B0\u5355\u4F4D\u4EFB\u73B0\u804C\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-15",
        name: "\u662F\u5426\u5728\u5C97",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-16",
        name: "\u5C97\u4F4D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-17",
        name: "\u603B\u5468\u8BFE\u65F6\u6570",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "local-hrd-18",
        name: "\u662F\u5426\u4EFB\u73ED\u4E3B\u4EFB",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-19",
        name: "\u4E0D\u5728\u5C97\u539F\u56E0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-1a",
        name: "\u4E0D\u5728\u5C97\u8D77\u59CB\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-1b",
        name: "\u4E0D\u5728\u5C97\u73B0\u5728\u4F55\u5904",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hrd-1c",
        name: "\u5907\u6CE8",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "system_personnel_status_local_hr_detail",
        name: "\u4EBA\u5458\u72B6\u6001",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u7CFB\u7EDF\u81EA\u52A8\u5B57\u6BB5\uFF1A\u5BFC\u5165\u65F6\u6309\u5728\u804C\u5DE5\u8D44/\u9000\u4F11\u5DE5\u8D44\u6BD4\u5BF9\u751F\u6210",
        hidden: true,
        displayOrder: 29
      }
    ],
    views: []
  },
  {
    name: "\u4EBA\u4E8B\u4FE1\u606F",
    worksheetId: "local-hr-info",
    fieldCount: 31,
    fields: [
      {
        fieldId: "local-hr-info-0",
        name: "\u5E8F\u53F7",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "local-hr-info-1",
        name: "\u5355\u4F4D\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-2",
        name: "\u59D3\u540D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-3",
        name: "\u6027\u522B",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-4",
        name: "\u8EAB\u4EFD\u8BC1\u53F7\u7801",
        type: "\u8BC1\u4EF6",
        controlType: 7,
        desc: "Identity \u8BC1\u4EF6\u53F7"
      },
      {
        fieldId: "hr_person_code",
        name: "\u4EBA\u5458\u7F16\u53F7",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u8C03\u8D44\u7B80\u8868\u91CC\u7684\u4EBA\u5458\u7F16\u53F7\uFF08\u4EBA\u793E\u7CFB\u7EDF\u552F\u4E00\u7F16\u53F7\uFF09\uFF1B\u9996\u6B21\u6309\u59D3\u540D\u5BF9\u4E0A\u540E\u7531\u8C03\u8D44\u6BD4\u5BF9\u5199\u5165\uFF0C\u4EE5\u540E\u6309\u7F16\u53F7\u5BF9\u4EBA"
      },
      {
        fieldId: "local-hr-info-5",
        name: "\u6C11\u65CF",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-6",
        name: "\u7C4D\u8D2F",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-7",
        name: "\u653F\u6CBB\u9762\u8C8C",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-8",
        name: "\u5165\u515A\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-9",
        name: "\u51FA\u751F\u65E5\u671F",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-a",
        name: "\u8054\u7CFB\u7535\u8BDD",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-b",
        name: "\u73B0\u4F4F\u5740",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-c",
        name: "\u6700\u9AD8\u5B66\u5386",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "localhrinfo_1777985874541_30",
        name: "\u53C2\u52A0\u5DE5\u4F5C\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-work-years",
        name: "\u5DE5\u9F84",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-applicable-school-years",
        name: "\u5E94\u8BA1\u5B66\u9F84",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "local-hr-info-township-years",
        name: "\u4E61\u9547\u5DE5\u4F5C\u5E74\u9650",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-d",
        name: "\u672C\u53BF\u5165\u7F16\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-e",
        name: "\u804C\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "localhrinfo_1777985851359_29",
        name: "\u804C\u7EA7",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-f",
        name: "\u804C\u79F0\u5B66\u79D1",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-g",
        name: "\u804C\u79F0\u83B7\u5F97\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-j",
        name: "\u85AA\u7EA7",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09"
      },
      {
        fieldId: "local-hr-info-h",
        name: "\u5C97\u4F4D\u804C\u52A1",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-i",
        name: "\u4EFB\u547D\u5355\u4F4D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-m",
        name: "\u6279\u590D\u6587\u53F7",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-k",
        name: "\u5728\u73B0\u5355\u4F4D\u4EFB\u73B0\u804C\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-bank-name",
        name: "\u5DE5\u8D44\u5361\u5F00\u6237\u94F6\u884C",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-bank-card",
        name: "\u5DE5\u8D44\u5361\u5361\u53F7",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-hr-info-s",
        name: "\u5907\u6CE8",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "system_personnel_status_local_hr_info",
        name: "\u4EBA\u5458\u72B6\u6001",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u7CFB\u7EDF\u81EA\u52A8\u5B57\u6BB5\uFF1A\u5BFC\u5165\u65F6\u6309\u5728\u804C\u5DE5\u8D44/\u9000\u4F11\u5DE5\u8D44\u6BD4\u5BF9\u751F\u6210",
        hidden: true,
        displayOrder: 27
      }
    ],
    views: []
  },
  {
    name: "\u6559\u804C\u5DE5\u5B66\u5386",
    worksheetId: "local-hr-edu",
    fieldCount: 6,
    fields: [
      {
        fieldId: "local-edu-0",
        name: "\u6559\u804C\u5DE5\u8EAB\u4EFD\u8BC1\u53F7",
        type: "\u8BC1\u4EF6",
        controlType: 7,
        desc: "Identity \u8BC1\u4EF6\u53F7",
        displayOrder: 0
      },
      {
        fieldId: "system_child_name_local_hr_edu",
        name: "\u59D3\u540D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u7531\u5728\u7F16\u6559\u804C\u5DE5\u57FA\u672C\u4FE1\u606F\u5BFC\u5165\u65F6\u81EA\u52A8\u5E26\u5165",
        displayOrder: 1
      },
      {
        fieldId: "local-edu-1",
        name: "\u5B66\u5386\u7C7B\u522B",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        displayOrder: 2
      },
      {
        fieldId: "local-edu-2",
        name: "\u6BD5\u4E1A\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        displayOrder: 3
      },
      {
        fieldId: "local-edu-3",
        name: "\u5B66\u5386",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        displayOrder: 4
      },
      {
        fieldId: "local-edu-4",
        name: "\u6BD5\u4E1A\u9662\u6821",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        displayOrder: 5
      },
      {
        fieldId: "local-edu-5",
        name: "\u4E13\u4E1A",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        displayOrder: 6
      },
      {
        fieldId: "system_personnel_status_local_hr_edu",
        name: "\u4EBA\u5458\u72B6\u6001",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u7CFB\u7EDF\u81EA\u52A8\u5B57\u6BB5\uFF1A\u5BFC\u5165\u65F6\u6309\u5728\u804C\u5DE5\u8D44/\u9000\u4F11\u5DE5\u8D44\u6BD4\u5BF9\u751F\u6210",
        hidden: true,
        displayOrder: 7
      }
    ],
    views: []
  },
  {
    name: "\u6559\u804C\u5DE5\u6559\u5E08\u8D44\u683C",
    worksheetId: "local-hr-cert",
    fieldCount: 5,
    fields: [
      {
        fieldId: "local-cert-0",
        name: "\u6559\u804C\u5DE5\u8EAB\u4EFD\u8BC1\u53F7",
        type: "\u8BC1\u4EF6",
        controlType: 7,
        desc: "Identity \u8BC1\u4EF6\u53F7",
        displayOrder: 0
      },
      {
        fieldId: "system_child_name_local_hr_cert",
        name: "\u59D3\u540D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u7531\u5728\u7F16\u6559\u804C\u5DE5\u57FA\u672C\u4FE1\u606F\u5BFC\u5165\u65F6\u81EA\u52A8\u5E26\u5165",
        displayOrder: 1
      },
      {
        fieldId: "local-cert-1",
        name: "\u5B66\u6BB5",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        displayOrder: 2
      },
      {
        fieldId: "local-cert-2",
        name: "\u5B66\u79D1",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        displayOrder: 3
      },
      {
        fieldId: "local-cert-3",
        name: "\u8BC1\u4E66\u53F7\u7801",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        displayOrder: 4
      },
      {
        fieldId: "local-cert-4",
        name: "\u5B9A\u671F\u6CE8\u518C\u6709\u6548\u671F",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        displayOrder: 5
      },
      {
        fieldId: "system_personnel_status_local_hr_cert",
        name: "\u4EBA\u5458\u72B6\u6001",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u7CFB\u7EDF\u81EA\u52A8\u5B57\u6BB5\uFF1A\u5BFC\u5165\u65F6\u6309\u5728\u804C\u5DE5\u8D44/\u9000\u4F11\u5DE5\u8D44\u6BD4\u5BF9\u751F\u6210",
        hidden: true,
        displayOrder: 6
      }
    ],
    views: []
  },
  {
    name: "\u6559\u804C\u5DE5\u4EFB\u6559\u4FE1\u606F",
    worksheetId: "local-hr-teach",
    fieldCount: 5,
    fields: [
      {
        fieldId: "local-teach-0",
        name: "\u6559\u804C\u5DE5\u8EAB\u4EFD\u8BC1\u53F7",
        type: "\u8BC1\u4EF6",
        controlType: 7,
        desc: "Identity \u8BC1\u4EF6\u53F7",
        displayOrder: 0
      },
      {
        fieldId: "system_child_name_local_hr_teach",
        name: "\u59D3\u540D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u7531\u5728\u7F16\u6559\u804C\u5DE5\u57FA\u672C\u4FE1\u606F\u5BFC\u5165\u65F6\u81EA\u52A8\u5E26\u5165",
        displayOrder: 1
      },
      {
        fieldId: "local-teach-1",
        name: "\u4EFB\u6559\u73ED\u7EA7",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        displayOrder: 2
      },
      {
        fieldId: "local-teach-2",
        name: "\u4EFB\u6559\u5B66\u79D1",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        displayOrder: 3
      },
      {
        fieldId: "local-teach-3",
        name: "\u5468\u8BFE\u65F6",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double\uFF08666.66\uFF09",
        displayOrder: 4
      },
      {
        fieldId: "local-teach-4",
        name: "\u5B66\u671F",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        displayOrder: 5
      },
      {
        fieldId: "system_personnel_status_local_hr_teach",
        name: "\u4EBA\u5458\u72B6\u6001",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u7CFB\u7EDF\u81EA\u52A8\u5B57\u6BB5\uFF1A\u5BFC\u5165\u65F6\u6309\u5728\u804C\u5DE5\u8D44/\u9000\u4F11\u5DE5\u8D44\u6BD4\u5BF9\u751F\u6210",
        hidden: true,
        displayOrder: 6
      }
    ],
    views: []
  },
  {
    name: "\u6559\u804C\u5DE5\u5DE5\u4F5C\u5C65\u5386",
    worksheetId: "local-hr-work",
    fieldCount: 6,
    fields: [
      {
        fieldId: "local-work-0",
        name: "\u6559\u804C\u5DE5\u8EAB\u4EFD\u8BC1\u53F7",
        type: "\u8BC1\u4EF6",
        controlType: 7,
        desc: "Identity \u8BC1\u4EF6\u53F7",
        displayOrder: 0
      },
      {
        fieldId: "system_child_name_local_hr_work",
        name: "\u59D3\u540D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u7531\u5728\u7F16\u6559\u804C\u5DE5\u57FA\u672C\u4FE1\u606F\u5BFC\u5165\u65F6\u81EA\u52A8\u5E26\u5165",
        displayOrder: 1
      },
      {
        fieldId: "local-work-1",
        name: "\u5F00\u59CB\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        displayOrder: 2
      },
      {
        fieldId: "local-work-2",
        name: "\u7ED3\u675F\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        displayOrder: 3
      },
      {
        fieldId: "local-work-3",
        name: "\u5DE5\u4F5C\u5355\u4F4D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        displayOrder: 4
      },
      {
        fieldId: "local-work-4",
        name: "\u804C\u52A1\u5C97\u4F4D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        displayOrder: 5
      },
      {
        fieldId: "local-work-5",
        name: "\u8BF4\u660E",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        displayOrder: 6
      },
      {
        fieldId: "system_personnel_status_local_hr_work",
        name: "\u4EBA\u5458\u72B6\u6001",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u7CFB\u7EDF\u81EA\u52A8\u5B57\u6BB5\uFF1A\u5BFC\u5165\u65F6\u6309\u5728\u804C\u5DE5\u8D44/\u9000\u4F11\u5DE5\u8D44\u6BD4\u5BF9\u751F\u6210",
        hidden: true,
        displayOrder: 7
      }
    ],
    views: []
  },
  {
    name: "\u804C\u7EA7\u7B80\u5386",
    worksheetId: "local-rank-resume",
    fieldCount: 6,
    fields: [
      {
        fieldId: "local-rank-resume-0",
        name: "\u59D3\u540D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-rank-resume-1",
        name: "\u8EAB\u4EFD\u8BC1\u53F7\u7801",
        type: "\u8BC1\u4EF6",
        controlType: 7,
        desc: "Identity \u8BC1\u4EF6\u53F7"
      },
      {
        fieldId: "local-rank-resume-2",
        name: "\u5F00\u59CB\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-rank-resume-3",
        name: "\u5DE5\u8D44\u804C\u7EA7",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-rank-resume-4",
        name: "\u5DE5\u8D44\u7C7B\u578B",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "local-rank-resume-5",
        name: "\u804C\u52A1\u7C7B\u522B",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C"
      },
      {
        fieldId: "system_personnel_status_local_rank_resume",
        name: "\u4EBA\u5458\u72B6\u6001",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "\u7CFB\u7EDF\u81EA\u52A8\u5B57\u6BB5\uFF1A\u5BFC\u5165\u65F6\u6309\u5728\u804C\u5DE5\u8D44/\u9000\u4F11\u5DE5\u8D44\u6BD4\u5BF9\u751F\u6210",
        hidden: true,
        displayOrder: 6
      }
    ],
    views: []
  },
  {
    name: "\u793E\u4FDD\u660E\u7EC6",
    worksheetId: "local-social-detail-001",
    fieldCount: 22,
    fields: [
      {
        fieldId: "local-detail-\u5355\u4F4D\u7F16\u53F7",
        name: "\u5355\u4F4D\u7F16\u53F7",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 0
      },
      {
        fieldId: "local-detail-\u8D39\u6B3E\u6240\u5C5E\u671F\u8D77",
        name: "\u8D39\u6B3E\u6240\u5C5E\u671F\u8D77",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 1
      },
      {
        fieldId: "local-detail-\u8D39\u6B3E\u6240\u5C5E\u671F\u6B62",
        name: "\u8D39\u6B3E\u6240\u5C5E\u671F\u6B62",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 2
      },
      {
        fieldId: "local-detail-\u7F34\u8D39\u4EBA\u6570",
        name: "\u7F34\u8D39\u4EBA\u6570",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 3
      },
      {
        fieldId: "local-detail-\u7F34\u8D39\u5DE5\u8D44\u5408\u8BA1",
        name: "\u7F34\u8D39\u5DE5\u8D44\u5408\u8BA1",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 4
      },
      {
        fieldId: "local-detail-\u7F34\u8D39\u57FA\u6570",
        name: "\u7F34\u8D39\u57FA\u6570",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 5
      },
      {
        fieldId: "local-detail-\u8D39\u7387",
        name: "\u8D39\u7387",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 6
      },
      {
        fieldId: "local-detail-\u5E94\u7F34\u8D39\u989D",
        name: "\u5E94\u7F34\u8D39\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 7
      },
      {
        fieldId: "local-detail-\u51CF\u514D\u91D1\u989D",
        name: "\u51CF\u514D\u91D1\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 8
      },
      {
        fieldId: "local-detail-\u5E94\u8865\u9000\u8D39\u989D",
        name: "\u5E94\u8865\u9000\u8D39\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 9
      },
      {
        fieldId: "local-detail-\u62B5\u7F34\u91D1\u989D",
        name: "\u62B5\u7F34\u91D1\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 10
      },
      {
        fieldId: "local-detail-\u5B9E\u9645\u5E94\u7F34\u7EB3\u8D39\u989D",
        name: "\u5B9E\u9645\u5E94\u7F34\u7EB3\u8D39\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 11
      },
      {
        fieldId: "local-detail-\u5F81\u6536\u9879\u76EE",
        name: "\u5F81\u6536\u9879\u76EE",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 12
      },
      {
        fieldId: "local-detail-\u5F81\u6536\u54C1\u76EE",
        name: "\u5F81\u6536\u54C1\u76EE",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 13
      },
      {
        fieldId: "local-detail-\u5F81\u6536\u5B50\u76EE",
        name: "\u5F81\u6536\u5B50\u76EE",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 14
      },
      {
        fieldId: "local-detail-\u6570\u636E\u6765\u6E90",
        name: "\u6570\u636E\u6765\u6E90",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 15
      },
      {
        fieldId: "local-detail-\u7F34\u8D39\u7C7B\u578B",
        name: "\u7F34\u8D39\u7C7B\u578B",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 16
      },
      {
        fieldId: "local-detail-\u4E3B\u7BA1\u7A0E\u52A1\u673A\u5173",
        name: "\u4E3B\u7BA1\u7A0E\u52A1\u673A\u5173",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 17
      },
      {
        fieldId: "local-detail-\u793E\u4FDD\u7ECF\u529E\u673A\u6784",
        name: "\u793E\u4FDD\u7ECF\u529E\u673A\u6784",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 18
      },
      {
        fieldId: "local-detail-\u793E\u4FDD\u6D41\u6C34\u53F7",
        name: "\u793E\u4FDD\u6D41\u6C34\u53F7",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 19
      },
      {
        fieldId: "local-detail-\u6765\u6E90\u6587\u4EF6",
        name: "\u6765\u6E90\u6587\u4EF6",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 20
      },
      {
        fieldId: "local-detail-\u5BFC\u5165\u65F6\u95F4",
        name: "\u5BFC\u5165\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 21
      }
    ],
    systemFields: [
      {
        fieldId: "rowid",
        alias: "(rowId)",
        name: "\u8BB0\u5F55ID",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "ownerid",
        alias: "(_owner)",
        name: "\u62E5\u6709\u8005",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "caid",
        alias: "(_createdBy)",
        name: "\u521B\u5EFA\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "ctime",
        alias: "(_createdAt)",
        name: "\u521B\u5EFA\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "utime",
        alias: "(_updatedAt)",
        name: "\u6700\u8FD1\u4FEE\u6539\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "uaid",
        alias: "(_updatedBy)",
        name: "\u6700\u8FD1\u4FEE\u6539\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfname",
        alias: "(_processName)",
        name: "\u6D41\u7A0B\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "wfcuaids",
        alias: "(_nodeAssignees)",
        name: "\u8282\u70B9\u8D1F\u8D23\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfcaid",
        alias: "(_initiatedBy)",
        name: "\u53D1\u8D77\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfctime",
        alias: "(_initiatedAt)",
        name: "\u53D1\u8D77\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfrtime",
        alias: "(_nodeStartedAt)",
        name: "\u8282\u70B9\u5F00\u59CB\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfcotime",
        alias: "(_approvalCompletedAt)",
        name: "\u5BA1\u6279\u5B8C\u6210\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfdtime",
        alias: "(_dueAt)",
        name: "\u622A\u6B62\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfftime",
        alias: "(_remainingTime)",
        name: "\u5269\u4F59\u65F6\u95F4",
        type: "\u516C\u5F0F\uFF08\u65E5\u671F\uFF09",
        controlType: 38
      },
      {
        fieldId: "wfstatus",
        alias: "(_processStatus)",
        name: "\u6D41\u7A0B\u72B6\u6001",
        type: "\u4E0B\u62C9",
        controlType: 11
      }
    ],
    views: [
      {
        viewId: "local-social-detail-001-view-all",
        name: "\u5168\u90E8",
        type: "\u8868\u683C"
      }
    ]
  },
  {
    name: "\u4E2A\u7A0E\u660E\u7EC6",
    worksheetId: "local-tax-detail-001",
    fieldCount: 53,
    fields: [
      {
        fieldId: "local-detail-\u5DE5\u53F7",
        name: "\u5DE5\u53F7",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 0
      },
      {
        fieldId: "local-detail-\u59D3\u540D",
        name: "\u59D3\u540D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 1
      },
      {
        fieldId: "local-detail-\u8BC1\u4EF6\u7C7B\u578B",
        name: "\u8BC1\u4EF6\u7C7B\u578B",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 2
      },
      {
        fieldId: "local-detail-\u8BC1\u4EF6\u53F7\u7801",
        name: "\u8BC1\u4EF6\u53F7\u7801",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 3
      },
      {
        fieldId: "local-detail-\u7A0E\u6B3E\u6240\u5C5E\u671F\u8D77",
        name: "\u7A0E\u6B3E\u6240\u5C5E\u671F\u8D77",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 4
      },
      {
        fieldId: "local-detail-\u7A0E\u6B3E\u6240\u5C5E\u671F\u6B62",
        name: "\u7A0E\u6B3E\u6240\u5C5E\u671F\u6B62",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 5
      },
      {
        fieldId: "local-detail-\u6240\u5F97\u9879\u76EE",
        name: "\u6240\u5F97\u9879\u76EE",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 6
      },
      {
        fieldId: "local-detail-\u672C\u671F\u6536\u5165",
        name: "\u672C\u671F\u6536\u5165",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 7
      },
      {
        fieldId: "local-detail-\u672C\u671F\u8D39\u7528",
        name: "\u672C\u671F\u8D39\u7528",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 8
      },
      {
        fieldId: "local-detail-\u672C\u671F\u514D\u7A0E\u6536\u5165",
        name: "\u672C\u671F\u514D\u7A0E\u6536\u5165",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 9
      },
      {
        fieldId: "local-detail-\u672C\u671F\u57FA\u672C\u517B\u8001\u4FDD\u9669\u8D39",
        name: "\u672C\u671F\u57FA\u672C\u517B\u8001\u4FDD\u9669\u8D39",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 10
      },
      {
        fieldId: "local-detail-\u672C\u671F\u57FA\u672C\u533B\u7597\u4FDD\u9669\u8D39",
        name: "\u672C\u671F\u57FA\u672C\u533B\u7597\u4FDD\u9669\u8D39",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 11
      },
      {
        fieldId: "local-detail-\u672C\u671F\u5931\u4E1A\u4FDD\u9669\u8D39",
        name: "\u672C\u671F\u5931\u4E1A\u4FDD\u9669\u8D39",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 12
      },
      {
        fieldId: "local-detail-\u672C\u671F\u4F4F\u623F\u516C\u79EF\u91D1",
        name: "\u672C\u671F\u4F4F\u623F\u516C\u79EF\u91D1",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 13
      },
      {
        fieldId: "local-detail-\u672C\u671F\u4F01\u4E1A\u804C\u4E1A\u5E74\u91D1",
        name: "\u672C\u671F\u4F01\u4E1A\u804C\u4E1A\u5E74\u91D1",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 14
      },
      {
        fieldId: "local-detail-\u672C\u671F\u5546\u4E1A\u5065\u5EB7\u4FDD\u9669\u8D39",
        name: "\u672C\u671F\u5546\u4E1A\u5065\u5EB7\u4FDD\u9669\u8D39",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 15
      },
      {
        fieldId: "local-detail-\u672C\u671F\u7A0E\u5EF6\u517B\u8001\u4FDD\u9669\u8D39",
        name: "\u672C\u671F\u7A0E\u5EF6\u517B\u8001\u4FDD\u9669\u8D39",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 16
      },
      {
        fieldId: "local-detail-\u672C\u671F\u516C\u52A1\u4EA4\u901A\u8D39\u7528",
        name: "\u672C\u671F\u516C\u52A1\u4EA4\u901A\u8D39\u7528",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 17
      },
      {
        fieldId: "local-detail-\u672C\u671F\u901A\u8BAF\u8D39\u7528",
        name: "\u672C\u671F\u901A\u8BAF\u8D39\u7528",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 18
      },
      {
        fieldId: "local-detail-\u672C\u671F\u5F8B\u5E08\u529E\u6848\u8D39\u7528",
        name: "\u672C\u671F\u5F8B\u5E08\u529E\u6848\u8D39\u7528",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 19
      },
      {
        fieldId: "local-detail-\u672C\u671F\u897F\u85CF\u9644\u52A0\u51CF\u9664\u8D39\u7528",
        name: "\u672C\u671F\u897F\u85CF\u9644\u52A0\u51CF\u9664\u8D39\u7528",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 20
      },
      {
        fieldId: "local-detail-\u672C\u671F\u5C55\u4E1A\u6210\u672C",
        name: "\u672C\u671F\u5C55\u4E1A\u6210\u672C",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 21
      },
      {
        fieldId: "local-detail-\u672C\u671F\u5176\u4ED6\u6263\u9664",
        name: "\u672C\u671F\u5176\u4ED6\u6263\u9664",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 22
      },
      {
        fieldId: "local-detail-\u7D2F\u8BA1\u6536\u5165\u989D",
        name: "\u7D2F\u8BA1\u6536\u5165\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 23
      },
      {
        fieldId: "local-detail-\u7D2F\u8BA1\u514D\u7A0E\u6536\u5165",
        name: "\u7D2F\u8BA1\u514D\u7A0E\u6536\u5165",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 24
      },
      {
        fieldId: "local-detail-\u7D2F\u8BA1\u51CF\u9664\u8D39\u7528",
        name: "\u7D2F\u8BA1\u51CF\u9664\u8D39\u7528",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 25
      },
      {
        fieldId: "local-detail-\u7D2F\u8BA1\u4E13\u9879\u6263\u9664",
        name: "\u7D2F\u8BA1\u4E13\u9879\u6263\u9664",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 26
      },
      {
        fieldId: "local-detail-\u7D2F\u8BA1\u5B50\u5973\u6559\u80B2\u652F\u51FA\u6263\u9664",
        name: "\u7D2F\u8BA1\u5B50\u5973\u6559\u80B2\u652F\u51FA\u6263\u9664",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 27
      },
      {
        fieldId: "local-detail-\u7D2F\u8BA1\u7EE7\u7EED\u6559\u80B2\u652F\u51FA\u6263\u9664",
        name: "\u7D2F\u8BA1\u7EE7\u7EED\u6559\u80B2\u652F\u51FA\u6263\u9664",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 28
      },
      {
        fieldId: "local-detail-\u7D2F\u8BA1\u4F4F\u623F\u8D37\u6B3E\u5229\u606F\u652F\u51FA\u6263\u9664",
        name: "\u7D2F\u8BA1\u4F4F\u623F\u8D37\u6B3E\u5229\u606F\u652F\u51FA\u6263\u9664",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 29
      },
      {
        fieldId: "local-detail-\u7D2F\u8BA1\u4F4F\u623F\u79DF\u91D1\u652F\u51FA\u6263\u9664",
        name: "\u7D2F\u8BA1\u4F4F\u623F\u79DF\u91D1\u652F\u51FA\u6263\u9664",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 30
      },
      {
        fieldId: "local-detail-\u7D2F\u8BA1\u8D61\u517B\u8001\u4EBA\u652F\u51FA\u6263\u9664",
        name: "\u7D2F\u8BA1\u8D61\u517B\u8001\u4EBA\u652F\u51FA\u6263\u9664",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 31
      },
      {
        fieldId: "local-detail-\u7D2F\u8BA13\u5C81\u4EE5\u4E0B\u5A74\u5E7C\u513F\u7167\u62A4",
        name: "\u7D2F\u8BA13\u5C81\u4EE5\u4E0B\u5A74\u5E7C\u513F\u7167\u62A4",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 32
      },
      {
        fieldId: "local-detail-\u7D2F\u8BA1\u4E2A\u4EBA\u517B\u8001\u91D1",
        name: "\u7D2F\u8BA1\u4E2A\u4EBA\u517B\u8001\u91D1",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 33
      },
      {
        fieldId: "local-detail-\u7D2F\u8BA1\u5176\u4ED6\u6263\u9664",
        name: "\u7D2F\u8BA1\u5176\u4ED6\u6263\u9664",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 34
      },
      {
        fieldId: "local-detail-\u7D2F\u8BA1\u51C6\u4E88\u6263\u9664\u7684\u6350\u8D60",
        name: "\u7D2F\u8BA1\u51C6\u4E88\u6263\u9664\u7684\u6350\u8D60",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 35
      },
      {
        fieldId: "local-detail-\u5176\u4ED6\u5355\u4F4D\u7D2F\u8BA1\u6536\u5165",
        name: "\u5176\u4ED6\u5355\u4F4D\u7D2F\u8BA1\u6536\u5165",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 36
      },
      {
        fieldId: "local-detail-\u5176\u4ED6\u5355\u4F4D\u7D2F\u8BA1\u6263\u9664",
        name: "\u5176\u4ED6\u5355\u4F4D\u7D2F\u8BA1\u6263\u9664",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 37
      },
      {
        fieldId: "local-detail-\u5176\u4ED6\u5355\u4F4D\u7D2F\u8BA1\u51CF\u514D\u7A0E\u989D",
        name: "\u5176\u4ED6\u5355\u4F4D\u7D2F\u8BA1\u51CF\u514D\u7A0E\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 38
      },
      {
        fieldId: "local-detail-\u5176\u4ED6\u5355\u4F4D\u7D2F\u8BA1\u5DF2\u7F34\u7A0E\u989D",
        name: "\u5176\u4ED6\u5355\u4F4D\u7D2F\u8BA1\u5DF2\u7F34\u7A0E\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 39
      },
      {
        fieldId: "local-detail-\u7D2F\u8BA1\u5E94\u7EB3\u7A0E\u6240\u5F97\u989D",
        name: "\u7D2F\u8BA1\u5E94\u7EB3\u7A0E\u6240\u5F97\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 40
      },
      {
        fieldId: "local-detail-\u7A0E\u7387",
        name: "\u7A0E\u7387",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 41
      },
      {
        fieldId: "local-detail-\u901F\u7B97\u6263\u9664\u6570",
        name: "\u901F\u7B97\u6263\u9664\u6570",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 42
      },
      {
        fieldId: "local-detail-\u7D2F\u8BA1\u5E94\u7EB3\u7A0E\u989D",
        name: "\u7D2F\u8BA1\u5E94\u7EB3\u7A0E\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 43
      },
      {
        fieldId: "local-detail-\u7D2F\u8BA1\u51CF\u514D\u7A0E\u989D",
        name: "\u7D2F\u8BA1\u51CF\u514D\u7A0E\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 44
      },
      {
        fieldId: "local-detail-\u7D2F\u8BA1\u5E94\u6263\u7F34\u7A0E\u989D",
        name: "\u7D2F\u8BA1\u5E94\u6263\u7F34\u7A0E\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 45
      },
      {
        fieldId: "local-detail-\u5DF2\u7F34\u7A0E\u989D",
        name: "\u5DF2\u7F34\u7A0E\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 46
      },
      {
        fieldId: "local-detail-\u5E94\u8865\u9000\u7A0E\u989D",
        name: "\u5E94\u8865\u9000\u7A0E\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 47
      },
      {
        fieldId: "local-detail-\u5907\u6CE8",
        name: "\u5907\u6CE8",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 48
      },
      {
        fieldId: "local-detail-\u5355\u4F4D\u7F16\u7801",
        name: "\u5355\u4F4D\u7F16\u7801",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 49
      },
      {
        fieldId: "local-detail-\u5355\u4F4D\u540D\u79F0",
        name: "\u5355\u4F4D\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 50
      },
      {
        fieldId: "local-detail-\u6765\u6E90\u6587\u4EF6",
        name: "\u6765\u6E90\u6587\u4EF6",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 51
      },
      {
        fieldId: "local-detail-\u5BFC\u5165\u65F6\u95F4",
        name: "\u5BFC\u5165\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 52
      }
    ],
    systemFields: [
      {
        fieldId: "rowid",
        alias: "(rowId)",
        name: "\u8BB0\u5F55ID",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "ownerid",
        alias: "(_owner)",
        name: "\u62E5\u6709\u8005",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "caid",
        alias: "(_createdBy)",
        name: "\u521B\u5EFA\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "ctime",
        alias: "(_createdAt)",
        name: "\u521B\u5EFA\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "utime",
        alias: "(_updatedAt)",
        name: "\u6700\u8FD1\u4FEE\u6539\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "uaid",
        alias: "(_updatedBy)",
        name: "\u6700\u8FD1\u4FEE\u6539\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfname",
        alias: "(_processName)",
        name: "\u6D41\u7A0B\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "wfcuaids",
        alias: "(_nodeAssignees)",
        name: "\u8282\u70B9\u8D1F\u8D23\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfcaid",
        alias: "(_initiatedBy)",
        name: "\u53D1\u8D77\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfctime",
        alias: "(_initiatedAt)",
        name: "\u53D1\u8D77\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfrtime",
        alias: "(_nodeStartedAt)",
        name: "\u8282\u70B9\u5F00\u59CB\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfcotime",
        alias: "(_approvalCompletedAt)",
        name: "\u5BA1\u6279\u5B8C\u6210\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfdtime",
        alias: "(_dueAt)",
        name: "\u622A\u6B62\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfftime",
        alias: "(_remainingTime)",
        name: "\u5269\u4F59\u65F6\u95F4",
        type: "\u516C\u5F0F\uFF08\u65E5\u671F\uFF09",
        controlType: 38
      },
      {
        fieldId: "wfstatus",
        alias: "(_processStatus)",
        name: "\u6D41\u7A0B\u72B6\u6001",
        type: "\u4E0B\u62C9",
        controlType: 11
      }
    ],
    views: [
      {
        viewId: "local-tax-detail-001-view-all",
        name: "\u5168\u90E8",
        type: "\u8868\u683C"
      }
    ]
  },
  {
    name: "\u516C\u79EF\u91D1\u660E\u7EC6",
    worksheetId: "local-housing-fund-detail-001",
    fieldCount: 10,
    fields: [
      {
        fieldId: "local-detail-\u5355\u4F4D\u7F16\u7801",
        name: "\u5355\u4F4D\u7F16\u7801",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 0
      },
      {
        fieldId: "local-detail-\u5355\u4F4D\u540D\u79F0",
        name: "\u5355\u4F4D\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 1
      },
      {
        fieldId: "local-detail-\u5E74",
        name: "\u5E74",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 2
      },
      {
        fieldId: "local-detail-\u6708",
        name: "\u6708",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 3
      },
      {
        fieldId: "local-detail-\u8BC1\u4EF6\u53F7\u7801",
        name: "\u8BC1\u4EF6\u53F7\u7801",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 4
      },
      {
        fieldId: "local-detail-\u59D3\u540D",
        name: "\u59D3\u540D",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 5
      },
      {
        fieldId: "local-detail-\u4E2A\u4EBA\u91D1\u989D",
        name: "\u4E2A\u4EBA\u91D1\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 6
      },
      {
        fieldId: "local-detail-\u5355\u4F4D\u91D1\u989D",
        name: "\u5355\u4F4D\u91D1\u989D",
        type: "\u6570\u503C",
        controlType: 6,
        desc: "Double",
        hidden: false,
        displayOrder: 7
      },
      {
        fieldId: "local-detail-\u6765\u6E90\u6587\u4EF6",
        name: "\u6765\u6E90\u6587\u4EF6",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 8
      },
      {
        fieldId: "local-detail-\u5BFC\u5165\u65F6\u95F4",
        name: "\u5BFC\u5165\u65F6\u95F4",
        type: "\u6587\u672C\u6846",
        controlType: 2,
        desc: "String \u6587\u672C",
        hidden: false,
        displayOrder: 9
      }
    ],
    systemFields: [
      {
        fieldId: "rowid",
        alias: "(rowId)",
        name: "\u8BB0\u5F55ID",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "ownerid",
        alias: "(_owner)",
        name: "\u62E5\u6709\u8005",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "caid",
        alias: "(_createdBy)",
        name: "\u521B\u5EFA\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "ctime",
        alias: "(_createdAt)",
        name: "\u521B\u5EFA\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "utime",
        alias: "(_updatedAt)",
        name: "\u6700\u8FD1\u4FEE\u6539\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "uaid",
        alias: "(_updatedBy)",
        name: "\u6700\u8FD1\u4FEE\u6539\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfname",
        alias: "(_processName)",
        name: "\u6D41\u7A0B\u540D\u79F0",
        type: "\u6587\u672C\u6846",
        controlType: 2
      },
      {
        fieldId: "wfcuaids",
        alias: "(_nodeAssignees)",
        name: "\u8282\u70B9\u8D1F\u8D23\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfcaid",
        alias: "(_initiatedBy)",
        name: "\u53D1\u8D77\u4EBA",
        type: "\u6210\u5458",
        controlType: 26
      },
      {
        fieldId: "wfctime",
        alias: "(_initiatedAt)",
        name: "\u53D1\u8D77\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfrtime",
        alias: "(_nodeStartedAt)",
        name: "\u8282\u70B9\u5F00\u59CB\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfcotime",
        alias: "(_approvalCompletedAt)",
        name: "\u5BA1\u6279\u5B8C\u6210\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfdtime",
        alias: "(_dueAt)",
        name: "\u622A\u6B62\u65F6\u95F4",
        type: "\u65E5\u671F\u548C\u65F6\u95F4",
        controlType: 16
      },
      {
        fieldId: "wfftime",
        alias: "(_remainingTime)",
        name: "\u5269\u4F59\u65F6\u95F4",
        type: "\u516C\u5F0F\uFF08\u65E5\u671F\uFF09",
        controlType: 38
      },
      {
        fieldId: "wfstatus",
        alias: "(_processStatus)",
        name: "\u6D41\u7A0B\u72B6\u6001",
        type: "\u4E0B\u62C9",
        controlType: 11
      }
    ],
    views: [
      {
        viewId: "local-housing-fund-detail-001-view-all",
        name: "\u5168\u90E8",
        type: "\u8868\u683C"
      }
    ]
  }
];

// app/src/shared/hrProfileExchange.ts
function parseHrProfileProjection(value, rowUids) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("\u7EDF\u4E00\u6863\u6848\u6765\u6E90\u7F3A\u5931");
  const p = value;
  const string = (v, max = 160) => {
    if (typeof v !== "string" || !v || v.length > max) throw Error("\u6863\u6848\u6807\u8BC6\u65E0\u6548");
    return v;
  };
  const exchangeUid = string(p.exchangeUid), asOf = string(p.asOf, 10), sourceHash = string(p.sourceHash, 64);
  if (!/^[a-zA-Z0-9:_-]+$/.test(exchangeUid) || !/^\d{4}-\d{2}-\d{2}$/.test(asOf) || !Number.isFinite(Date.parse(asOf)) || new Date(asOf).toISOString().slice(0, 10) !== asOf || !/^[0-9a-f]{64}$/.test(sourceHash)) throw Error("\u6863\u6848\u6765\u6E90\u65E5\u671F\u6216\u6307\u7EB9\u65E0\u6548");
  const capabilities = p.capabilities;
  if (!Array.isArray(capabilities) || capabilities.length !== 2 || !["canonical-person-v1", "receipt-v1"].every((v) => capabilities.includes(v))) throw Error("\u7EDF\u4E00\u6863\u6848\u4EA4\u6362\u80FD\u529B\u4E0D\u517C\u5BB9");
  if (!Array.isArray(p.people) || p.people.length !== rowUids.length) throw Error("\u7A33\u5B9A\u4EBA\u5458\u5173\u8054\u4E0D\u5B8C\u6574");
  const ids = /* @__PURE__ */ new Set(), rows = /* @__PURE__ */ new Set();
  const people = p.people.map((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("\u4EBA\u5458\u5173\u8054\u65E0\u6548");
    const r = raw, personUid = string(r.personUid), rowUid = string(r.rowUid), sourceFingerprint = string(r.sourceFingerprint, 64);
    if (ids.has(personUid) || rows.has(rowUid) || !rowUids.includes(rowUid) || !/^[0-9a-f]{64}$/.test(sourceFingerprint) || !Number.isSafeInteger(r.revision) || Number(r.revision) < 1) throw Error("\u4EBA\u5458\u5173\u8054\u91CD\u590D\u6216\u7248\u672C\u65E0\u6548");
    ids.add(personUid);
    rows.add(rowUid);
    return { personUid, rowUid, sourceFingerprint, revision: Number(r.revision) };
  });
  return { exchangeUid, asOf, sourceHash, capabilities: ["canonical-person-v1", "receipt-v1"], people };
}

// app/src/shared/hrWorksheets.ts
var hrTableNames = ["\u4EBA\u4E8B\u4FE1\u606F", "\u5728\u7F16\u6559\u804C\u5DE5\u57FA\u672C\u4FE1\u606F", "\u6559\u804C\u5DE5\u5B66\u5386", "\u6559\u804C\u5DE5\u6559\u5E08\u8D44\u683C", "\u6559\u804C\u5DE5\u4EFB\u6559\u4FE1\u606F", "\u6559\u804C\u5DE5\u5DE5\u4F5C\u5C65\u5386", "\u804C\u7EA7\u7B80\u5386"];
var financeFields = ["\u4EBA\u5458\u7F16\u53F7", "\u85AA\u7EA7", "\u5DE5\u8D44\u5361\u5F00\u6237\u94F6\u884C", "\u5DE5\u8D44\u5361\u5361\u53F7", "\u5DE5\u8D44\u804C\u7EA7", "\u5DE5\u8D44\u7C7B\u578B"];
var derivedFields = ["\u5E8F\u53F7", "\u5DE5\u9F84", "\u4EBA\u5458\u72B6\u6001"];
var hrTables = hrTableNames.map((name) => {
  const sheet = worksheets_retained_default.find((s) => s.name === name);
  if (!sheet) throw Error(`\u7F3A\u5C11\u4EBA\u4E8B\u5B57\u6BB5\u5B9A\u4E49\uFF1A${name}`);
  return { name, fields: sheet.fields.map((f) => f.name), identity: name.startsWith("\u6559\u804C\u5DE5") ? "\u6559\u804C\u5DE5\u8EAB\u4EFD\u8BC1\u53F7" : "\u8EAB\u4EFD\u8BC1\u53F7\u7801", single: name === "\u4EBA\u4E8B\u4FE1\u606F" || name === "\u5728\u7F16\u6559\u804C\u5DE5\u57FA\u672C\u4FE1\u606F" };
});
function hrObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("\u4EBA\u4E8B\u6570\u636E\u683C\u5F0F\u65E0\u6548");
  return value;
}
function hrDefinition(name) {
  const table = hrTables.find((t) => t.name === name);
  if (!table) throw Error("\u4E0D\u652F\u6301\u7684\u4EBA\u4E8B\u8868");
  return table;
}
function hrValues(tableName, input) {
  const table = hrDefinition(tableName), obj = hrObject(input), result = {};
  for (const key of Object.keys(obj)) if (!table.fields.includes(key)) throw Error(`\u672A\u77E5\u5B57\u6BB5\uFF1A${key}`);
  for (const key of table.fields) {
    const value = obj[key] ?? null;
    if (value !== null && typeof value !== "string" && typeof value !== "number") throw Error(`\u5B57\u6BB5\u683C\u5F0F\u65E0\u6548\uFF1A${key}`);
    if (typeof value === "string" && value.length > 4e3 || typeof value === "number" && !Number.isFinite(value)) throw Error(`\u5B57\u6BB5\u503C\u65E0\u6548\uFF1A${key}`);
    const definition = worksheets_retained_default.find((s) => s.name === tableName)?.fields.find((f) => f.name === key);
    if (definition && [6, 31].includes(definition.controlType) && value !== null && value !== "") {
      const number = Number(value);
      if (!Number.isFinite(number)) throw Error(`\u8BF7\u8F93\u5165\u6709\u6548\u6570\u5B57\uFF1A${key}`);
      result[key] = number;
    } else result[key] = value === "" ? null : value;
  }
  if (!String(result[table.identity] || "").trim() || !String(result["\u59D3\u540D"] || "").trim()) throw Error("\u59D3\u540D\u548C\u8EAB\u4EFD\u8BC1\u53F7\u7801\u5FC5\u586B");
  return result;
}
function hrEqual(a, b) {
  if (a === null || b === null) return a === b;
  return JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k]])) === JSON.stringify(Object.keys(b).sort().map((k) => [k, b[k]]));
}
function parseHrExchange(input) {
  const p = hrObject(input);
  if (p.format !== "gongzi.hr-worksheets" || ![1, 2, 3].includes(Number(p.version)) || typeof p.version !== "number" || typeof p.schoolCode !== "string" || !/^\d{6}$/.test(p.schoolCode) || typeof p.schoolName !== "string" || !p.schoolName.trim()) throw Error("\u4EBA\u4E8B\u4EA4\u6362\u6587\u4EF6\u6216\u5B66\u6821\u7F16\u7801\u65E0\u6548");
  if (!Array.isArray(p.rows) || p.rows.length > 2e4) throw Error("\u4EBA\u4E8B\u4EA4\u6362\u6700\u591A20000\u6761");
  const corrections = [];
  if (p.version === 2 || p.version === 3 && p.identityCorrections !== void 0) {
    if (!Array.isArray(p.identityCorrections) || !p.identityCorrections.length || p.identityCorrections.length > 2e4) throw Error("\u8EAB\u4EFD\u66F4\u6B63\u4E8B\u4EF6\u7F3A\u5931\u6216\u8FC7\u591A");
    const eventIds = /* @__PURE__ */ new Set();
    for (const raw of p.identityCorrections) {
      const e = hrObject(raw), text = (key, max = 2e3) => {
        const v = e[key];
        if (typeof v !== "string" || !v.trim() || v.length > max) throw Error("\u8EAB\u4EFD\u66F4\u6B63\u4E8B\u4EF6\u5B57\u6BB5\u65E0\u6548\uFF1A" + key);
        return v.trim();
      };
      const id = text("id", 100);
      if (eventIds.has(id)) throw Error("\u91CD\u590D\u8EAB\u4EFD\u66F4\u6B63\u4E8B\u4EF6");
      eventIds.add(id);
      if (!Array.isArray(e.affected) || !e.affected.length || e.affected.length > 2e4) throw Error("\u8EAB\u4EFD\u66F4\u6B63\u7F3A\u5C11\u53D7\u5F71\u54CD\u8BB0\u5F55");
      const affected = e.affected.map((raw2) => {
        const r = hrObject(raw2);
        if (typeof r.table !== "string" || typeof r.uid !== "string" || !r.uid) throw Error("\u8EAB\u4EFD\u5173\u8054\u8BB0\u5F55\u65E0\u6548");
        hrDefinition(r.table);
        return { table: r.table, uid: r.uid };
      });
      const effectiveDate = text("effectiveDate", 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) || !Number.isFinite(Date.parse(effectiveDate)) || new Date(effectiveDate).toISOString().slice(0, 10) !== effectiveDate || effectiveDate > (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)) throw Error("\u8EAB\u4EFD\u66F4\u6B63\u751F\u6548\u65E5\u671F\u65E0\u6548\u6216\u5C1A\u672A\u751F\u6548");
      corrections.push({ id, personUid: text("personUid", 100), beforeIdentity: text("beforeIdentity", 80), beforeName: text("beforeName", 100), identity: text("identity", 80), name: text("name", 100), basis: text("basis"), actor: text("actor", 100), effectiveDate, affected });
    }
  } else if (p.identityCorrections !== void 0) throw Error("\u65E7\u4EA4\u6362\u683C\u5F0F\u4E0D\u80FD\u643A\u5E26\u8EAB\u4EFD\u66F4\u6B63");
  const keys = /* @__PURE__ */ new Set();
  const rows = p.rows.map((item) => {
    const r = hrObject(item);
    if (typeof r.table !== "string" || typeof r.uid !== "string" || !/^[a-zA-Z0-9:_-]{1,160}$/.test(r.uid)) throw Error("\u8BB0\u5F55\u6807\u8BC6\u65E0\u6548");
    const key = `${r.table}:${r.uid}`;
    if (keys.has(key)) throw Error("\u6587\u4EF6\u542B\u91CD\u590D\u8BB0\u5F55\u6807\u8BC6");
    keys.add(key);
    const values = hrValues(r.table, r.values), base = r.base === null ? null : hrValues(r.table, r.base);
    const id = hrDefinition(r.table).identity;
    if (base && (base[id] !== values[id] || base["\u59D3\u540D"] !== values["\u59D3\u540D"])) {
      let identity = String(base[id]).trim().toUpperCase(), name = String(base["\u59D3\u540D"]).trim();
      for (const e of corrections) if (e.affected.some((a) => a.table === r.table && a.uid === r.uid) && e.beforeIdentity.trim().toUpperCase() === identity && e.beforeName.trim() === name) {
        identity = e.identity.trim().toUpperCase();
        name = e.name.trim();
      }
      if (identity !== String(values[id]).trim().toUpperCase() || name !== String(values["\u59D3\u540D"]).trim()) throw Error("\u4EA4\u6362\u6587\u4EF6\u4E0D\u80FD\u76F4\u63A5\u53D8\u66F4\u4EBA\u5458\u8EAB\u4EFD\uFF0C\u987B\u5B8C\u6574\u66F4\u6B63\u4E8B\u4EF6\u548C\u4EBA\u5DE5\u6838\u5B9E");
    }
    if (values["\u5355\u4F4D\u540D\u79F0"] && values["\u5355\u4F4D\u540D\u79F0"] !== p.schoolName) throw Error("\u8BB0\u5F55\u5355\u4F4D\u4E0E\u6587\u4EF6\u5B66\u6821\u4E0D\u4E00\u81F4");
    return { table: r.table, uid: r.uid, base, values };
  });
  for (const e of corrections) for (const a of e.affected) if (!keys.has(`${a.table}:${a.uid}`)) throw Error("\u8EAB\u4EFD\u66F4\u6B63\u5173\u8054\u8BB0\u5F55\u4E0D\u5B8C\u6574");
  let profile;
  if (p.version === 3) {
    if (rows.some((r) => r.table !== "\u4EBA\u4E8B\u4FE1\u606F")) throw Error("\u7EDF\u4E00\u6863\u6848\u4EC5\u4F20\u9012\u5DE5\u8D44\u529E\u7406\u6240\u9700\u4EBA\u4E8B\u6295\u5F71");
    for (const row of rows) for (const field of [...financeFields, ...derivedFields]) if ((row.values[field] ?? null) !== (row.base?.[field] ?? null)) throw Error("\u7EDF\u4E00\u6863\u6848\u4E0D\u5F97\u6539\u5199\u8D22\u52A1\u6216\u6D3E\u751F\u5B57\u6BB5");
    profile = parseHrProfileProjection(p.profile, rows.map((r) => r.uid));
  } else if (p.profile !== void 0) throw Error("\u65E7\u7248\u672C\u4E0D\u80FD\u643A\u5E26\u7EDF\u4E00\u6863\u6848\u6765\u6E90");
  return { format: "gongzi.hr-worksheets", version: p.version === 3 ? 3 : p.version === 2 ? 2 : 1, schoolCode: p.schoolCode, schoolName: p.schoolName, rows, ...corrections.length ? { identityCorrections: corrections } : {}, ...profile ? { profile } : {} };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  derivedFields,
  financeFields,
  hrDefinition,
  hrEqual,
  hrObject,
  hrTableNames,
  hrTables,
  hrValues,
  parseHrExchange
});
