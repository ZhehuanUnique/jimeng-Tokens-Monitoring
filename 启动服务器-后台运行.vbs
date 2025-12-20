Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

scriptPath = fso.GetParentFolderName(WScript.ScriptFullName)
batPath = scriptPath & "\启动服务器-后台运行.bat"

If Not fso.FileExists(batPath) Then
    MsgBox "找不到启动脚本: " & batPath, vbCritical, "错误"
    WScript.Quit
End If

WshShell.Run """" & batPath & """", 0, False

Dim msgText
msgText = "服务器已在后台启动！" & vbCrLf & vbCrLf
msgText = msgText & "访问地址: http://localhost:8080" & vbCrLf
msgText = msgText & "管理界面: http://localhost:8080/admin.html" & vbCrLf & vbCrLf
msgText = msgText & "要停止服务器，请打开任务管理器，结束 node.exe 进程。"
MsgBox msgText, vbInformation, "即梦积分监控服务器"
