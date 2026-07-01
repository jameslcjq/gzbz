!macro preInit
  SetRegView 64
  WriteRegExpandStr HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation "D:\laojiu\gzbz2"
  WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "D:\laojiu\gzbz2"
  SetRegView 32
  WriteRegExpandStr HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation "D:\laojiu\gzbz2"
  WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "D:\laojiu\gzbz2"
!macroend

!macro customInit
  CreateDirectory "D:\laojiu"
  CreateDirectory "D:\laojiu\gzbz2"

  ${If} $INSTDIR == ""
    StrCpy $INSTDIR "D:\laojiu\gzbz2"
  ${ElseIf} $INSTDIR == "D:\laojiu\gzbz2\desktop"
    StrCpy $INSTDIR "D:\laojiu\gzbz2"
  ${ElseIf} $INSTDIR == "D:\laojiu\gzbz2"
    StrCpy $INSTDIR "D:\laojiu\gzbz2"
  ${EndIf}
!macroend

!macro customInstall
  Delete "$DESKTOP\老九工资报账系统2 (*).lnk"
  Delete "$DESKTOP\老九工资报账系统2-内网执行端 (*).lnk"
  Delete "$DESKTOP\数据导入2 (*).lnk"
  Delete "$DESKTOP\工资数据2.lnk"
  Delete "$DESKTOP\工资数据2 (*).lnk"
  CreateDirectory "D:\laojiu\gzbz2\gzbzdata"
  CreateDirectory "D:\laojiu\gzbz2\gzbzdata\工资数据"
  CreateDirectory "D:\laojiu\gzbz2\gzbzdata\temp"
  CreateDirectory "D:\laojiu\gzbz2\gzbzdata\userData"
  CreateDirectory "D:\laojiu\gzbz2\gzbzdata\invoice_files"
  CreateDirectory "D:\laojiu\gzbz2\gzbzdata\exports\reimbursement"
  CreateDirectory "D:\laojiu\gzbz2\gzbzdata\backups"
  CreateDirectory "D:\laojiu\gzbz2\gzbzdata\交换包\inbox"
  CreateDirectory "D:\laojiu\gzbz2\gzbzdata\交换包\imported"
  CreateDirectory "D:\laojiu\gzbz2\gzbzdata\交换包\failed"
  CreateDirectory "D:\laojiu\gzbz2\gzbzdata\交换包\quarantine"
  CreateDirectory "D:\laojiu\gzbz2\gzbzdata\交换包\outbox"
  CreateDirectory "D:\laojiu\gzbz2\gzbzdata\交换包\temp"
  CreateDirectory "D:\laojiu\gzbz2\数据导入2"
  CreateDirectory "D:\laojiu\gzbz2\数据导入2\已导入"
  CreateDirectory "D:\laojiu\gzbz2\数据导入2\导入失败"
  CreateShortcut "$DESKTOP\数据导入2.lnk" "D:\laojiu\gzbz2\数据导入2"
!macroend

!macro customRemoveFiles
  ; 卸载或升级时只删除程序文件，保留数据目录和数据导入目录。
  FindFirst $R0 $R1 "$INSTDIR\*.*"
  remove_loop:
    StrCmp $R1 "" remove_done
    StrCmp $R1 "." remove_next
    StrCmp $R1 ".." remove_next
    StrCmp $R1 "gzbz" remove_next
    StrCmp $R1 "gzbzdata" remove_next
    StrCmp $R1 "数据导入" remove_next
    StrCmp $R1 "数据导入2" remove_next

    IfFileExists "$INSTDIR\$R1\*.*" remove_dir remove_file
    remove_dir:
      RMDir /r "$INSTDIR\$R1"
      Goto remove_next
    remove_file:
      Delete "$INSTDIR\$R1"

    remove_next:
      FindNext $R0 $R1
      Goto remove_loop

  remove_done:
    FindClose $R0
    RMDir "$INSTDIR"
!macroend
