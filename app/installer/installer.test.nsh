!macro preInit
  SetRegView 64
  WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "D:\laojiu\gzbz-test\gongzibaozhang"
  SetRegView 32
  WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "D:\laojiu\gzbz-test\gongzibaozhang"
!macroend

!macro customInit
  StrCpy $INSTDIR "D:\laojiu\gzbz-test\gongzibaozhang"
!macroend

; Business data lives beside the program directory and is retained on uninstall.
!macro customInstall
  CreateDirectory "D:\laojiu\gzbz-test\gzbzdata"
  CreateDirectory "D:\laojiu\gzbz-test\数据导入"
  CreateDirectory "D:\laojiu\gzbz-test\工资数据"
  CreateDirectory "D:\laojiu\gzbz-test\数据输出"
!macroend
