Option Explicit
Dim shell, files, folder, command, result
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
folder = files.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = folder
command = "node.exe " & Chr(34) & files.BuildPath(folder, "server.mjs") & Chr(34) & " --open --quiet"
On Error Resume Next
result = shell.Run(command, 0, False)
If Err.Number <> 0 Then MsgBox "Fiberbench could not start. Install Node.js 22+ or use the documented startup method.", 48, "Fiberbench"
