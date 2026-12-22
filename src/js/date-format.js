(function () {
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

  function pad_(n) { return String(n).padStart(2, '0'); }

  // Acepta tanto "yyyy-MM-dd HH:mm:ss" (lo que escribe Apps Script,
  // Utilities.formatDate con TIMEZONE del negocio) como ISO con "T"/"Z" —
  // el replace solo entra en juego si hay espacio, así nunca rompe el caso ISO.
  function parse_(value) {
    return new Date(String(value).replace(' ', 'T'));
  }

  function format(value) {
    if (!value) return '';
    const d = parse_(value);
    if (isNaN(d.getTime())) return String(value);
    return pad_(d.getDate()) + '/' + MESES[d.getMonth()] + '/' + d.getFullYear() + ' ' +
      pad_(d.getHours()) + ':' + pad_(d.getMinutes()) + ':' + pad_(d.getSeconds());
  }

  function formatDateOnly(value) {
    if (!value) return '';
    const d = parse_(value);
    if (isNaN(d.getTime())) return String(value);
    return pad_(d.getDate()) + '/' + MESES[d.getMonth()] + '/' + d.getFullYear();
  }

  window.LTA_DATE = { format, formatDateOnly };
})();
