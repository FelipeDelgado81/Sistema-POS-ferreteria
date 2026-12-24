# Habla con las impresoras de Windows. Lo ejecuta windows.ts.
#   windows.ps1 listar   escribe los nombres, uno por linea
#   windows.ps1 enviar   manda a IMPRESORA los bytes que llegan en base64, sin pasar por el controlador
# Sin tildes en este archivo: el PowerShell de Windows las lee mal.
param([Parameter(Mandatory)][ValidateSet('listar', 'enviar')][string]$accion)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false

if ($accion -eq 'listar') {
  Add-Type -AssemblyName System.Drawing
  [Drawing.Printing.PrinterSettings]::InstalledPrinters | ForEach-Object { [Console]::WriteLine($_) }
  exit 0
}

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class Cola {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  class Documento { public string Nombre; public string Salida; public string Tipo; }

  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool OpenPrinterW(string nombre, out IntPtr impresora, IntPtr opciones);
  [DllImport("winspool.drv")]
  static extern bool ClosePrinter(IntPtr impresora);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool GetPrinterW(IntPtr impresora, int nivel, IntPtr datos, int largo, out int necesario);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern int StartDocPrinterW(IntPtr impresora, int nivel, [In] Documento documento);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool WritePrinter(IntPtr impresora, byte[] datos, int largo, out int escritos);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool EndDocPrinter(IntPtr impresora);

  static Exception Falla(string paso) {
    return new Exception(paso + " " + Marshal.GetLastWin32Error());
  }

  // Lee un numero de los datos de la impresora, tras `punteros` direcciones de memoria.
  static int Leer(IntPtr impresora, int nivel, int punteros) {
    int largo;
    GetPrinterW(impresora, nivel, IntPtr.Zero, 0, out largo);
    if (largo == 0) throw Falla("GetPrinter");
    IntPtr datos = Marshal.AllocHGlobal(largo);
    try {
      if (!GetPrinterW(impresora, nivel, datos, largo, out largo)) throw Falla("GetPrinter");
      return Marshal.ReadInt32(datos, punteros * IntPtr.Size);
    } finally { Marshal.FreeHGlobal(datos); }
  }

  public static string Enviar(string nombre, byte[] datos) {
    IntPtr impresora;
    if (!OpenPrinterW(nombre, out impresora, IntPtr.Zero)) {
      // 1801: no hay ninguna con ese nombre.
      if (Marshal.GetLastWin32Error() == 1801) return "NO_EXISTE";
      throw Falla("OpenPrinter");
    }
    try {
      // Si no esta lista, Windows guardaria el ticket y abriria el cajon mucho despues.
      if ((Leer(impresora, 4, 2) & 0x400) != 0) return "APAGADA";
      int estado = Leer(impresora, 6, 0);
      if ((estado & 0x10) != 0) return "SIN_PAPEL";
      if ((estado & 0x400000) != 0) return "TAPA_ABIERTA";
      if ((estado & 0x1) != 0) return "EN_PAUSA";
      if ((estado & 0x1082) != 0) return "APAGADA";

      if (StartDocPrinterW(impresora, 1, new Documento { Nombre = "Ticket", Tipo = "RAW" }) == 0) throw Falla("StartDocPrinter");
      int escritos;
      if (!WritePrinter(impresora, datos, datos.Length, out escritos) || escritos != datos.Length) throw Falla("WritePrinter");
      if (!EndDocPrinter(impresora)) throw Falla("EndDocPrinter");
      return "OK";
    } finally { ClosePrinter(impresora); }
  }
}
'@

[Console]::WriteLine([Cola]::Enviar($env:IMPRESORA, [Convert]::FromBase64String([Console]::In.ReadToEnd())))
