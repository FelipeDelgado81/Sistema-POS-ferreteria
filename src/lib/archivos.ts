export function descargar(blob: Blob, nombre: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nombre;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// Abre la ventana de impresión con un PDF, sin salir de la página.
export function imprimirPdf(blob: Blob): void {
  document.getElementById('para-imprimir')?.remove();
  const url = URL.createObjectURL(blob);
  const marco = document.createElement('iframe');
  marco.id = 'para-imprimir';
  // Con display: none algunos navegadores no imprimen.
  marco.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  marco.onload = () => {
    marco.contentWindow?.focus();
    marco.contentWindow?.print();
  };
  marco.src = url;
  document.body.appendChild(marco);
}
