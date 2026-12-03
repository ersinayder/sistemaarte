Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
agentScript = LCase(fso.BuildPath(scriptDir, "agent.js"))
batFile = fso.BuildPath(scriptDir, "iniciar-agente.bat")

alreadyRunning = False
On Error Resume Next
Set wmi = GetObject("winmgmts:\\.\root\cimv2")
Set procs = wmi.ExecQuery("Select CommandLine From Win32_Process Where Name = 'node.exe'")
For Each p In procs
  If Not IsNull(p.CommandLine) Then
    cmd = LCase(p.CommandLine)
    If InStr(cmd, agentScript) > 0 Then
      alreadyRunning = True
      Exit For
    End If
  End If
Next
On Error GoTo 0

If Not alreadyRunning Then
  Set WshShell = CreateObject("WScript.Shell")
  WshShell.Run Chr(34) & batFile & Chr(34), 0, False
  Set WshShell = Nothing
End If
