' EmmanFlix — inicia o supervisor (servidor + túnel) sem janela visível.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
nodeExe = "C:\Program Files\nodejs\node.exe"
If Not fso.FileExists(nodeExe) Then nodeExe = "node.exe"
sh.CurrentDirectory = root
sh.Run """" & nodeExe & """ """ & root & "\tools\supervisor.mjs""", 0, False
