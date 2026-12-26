# Builds SanadPhoneLink.exe with the C# compiler that comes with Windows.
param([string]$Out = "$PSScriptRoot\SanadPhoneLink.exe")
$fw = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319'
& "$fw\csc.exe" /nologo /warn:4 /optimize+ /platform:anycpu /target:exe "/out:$Out" /r:System.ServiceProcess.dll /r:System.Security.dll /r:System.Web.Extensions.dll /r:System.Windows.Forms.dll /r:System.Core.dll "$PSScriptRoot\PhoneLink.cs"
exit $LASTEXITCODE
