Option Explicit
Dim shell, files, root, command, result, nodeReady
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
root = files.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = root
On Error Resume Next
nodeReady = shell.Run("node.exe -e ""const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||a===22&&b>=12?0:1)""", 0, True)
If Err.Number <> 0 Then nodeReady = 1
Err.Clear
On Error GoTo 0
If nodeReady <> 0 Or Not files.FileExists(root & "\node_modules\vite\bin\vite.js") Then
  command = "cmd.exe /d /c " & Chr(34) & Chr(34) & root & "\Start-DisyLab.cmd" & Chr(34) & Chr(34)
  shell.Run command, 1, False
  WScript.Quit
End If
command = "node.exe """ & root & "\scripts\start-local.mjs"""
result = shell.Run(command, 0, True)
If result <> 0 Then
  MsgBox "DisyLab could not start. See .local\run\startup-error.txt, or run Start-DisyLab.cmd to see details.", vbExclamation, "DisyLab"
End If
