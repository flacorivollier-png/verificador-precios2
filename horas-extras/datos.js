// Guarda todo en este teléfono (IndexedDB). Nada se sube a internet.
const Datos = (() => {
  const mem = {}, oyentes = new Set();
  let bd = null;
  const esObj = x => x && typeof x === 'object' && !Array.isArray(x);
  const mezclar = (a, b) => {
    const o = { ...a };
    for (const k in b) o[k] = esObj(b[k]) && esObj(o[k]) ? mezclar(o[k], b[k]) : b[k];
    return o;
  };
  const error = e => ({ code: e?.name === 'QuotaExceededError' ? 'quota_exceeded' : 'unavailable' });
  const avisar = () => oyentes.forEach(f => f());

  // Lee y escribe en la misma transacción para no pisar cambios de otra pestaña.
  const cambiar = (ruta, fn) => new Promise((ok, mal) => {
    let nuevo, falla;
    const tx = bd.transaction('docs', 'readwrite'), s = tx.objectStore('docs'), r = s.get(ruta);
    r.onsuccess = () => {
      try { nuevo = fn(r.result); } catch (e) { falla = e; tx.abort(); return; }
      nuevo === undefined ? s.delete(ruta) : s.put(nuevo, ruta);
    };
    tx.oncomplete = () => { nuevo === undefined ? delete mem[ruta] : mem[ruta] = nuevo; avisar(); ok(); };
    tx.onabort = () => mal(falla || error(tx.error));
  });

  const doc = ruta => ({
    async get() { return { exists: ruta in mem, data: () => mem[ruta] }; },
    set: d => cambiar(ruta, () => d),
    update: d => cambiar(ruta, v => { if (!v) throw { code: 'invalid_argument' }; return mezclar(v, d); }),
    delete: () => cambiar(ruta, () => undefined),
  });
  const collection = (col, filtro) => ({
    where: (campo, _op, valor) => collection(col, [campo, valor]),
    add: d => doc(col + '/' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)).set(d),
    onSnapshot(cb) {
      const f = () => cb({
        metadata: { fromCache: false },
        docs: Object.keys(mem).filter(k => k.startsWith(col + '/') && (!filtro || mem[k][filtro[0]] === filtro[1]))
          .map(k => ({ id: k.slice(col.length + 1), data: () => mem[k] })),
      });
      oyentes.add(f); f();
    },
  });

  const leerTodo = () => new Promise((ok, mal) => {
    const c = bd.transaction('docs').objectStore('docs').openCursor(), t = {};
    c.onsuccess = () => { const q = c.result; if (q) { t[q.key] = q.value; q.continue(); } else ok(t); };
    c.onerror = () => mal(c.error);
  });
  const recargar = async () => { const t = await leerTodo(); for (const k in mem) delete mem[k]; Object.assign(mem, t); };

  async function abrir() {
    try {
      bd = await new Promise((ok, mal) => {
        const r = indexedDB.open('horas-extras', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('docs');
        r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
      });
      await recargar();
    } catch { return null; }
    navigator.storage?.persist?.().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (!document.hidden) recargar().then(avisar).catch(() => {}); });
    return { doc, collection };
  }

  const exportar = () => ({ app: 'horas-extras', version: 1, docs: { ...mem } });
  function validar(d) {
    if (d?.app !== 'horas-extras' || !esObj(d.docs)) throw 0;
    for (const [k, v] of Object.entries(d.docs)) if (!/^(empleados|feriados|meses)\/[\w-]+$/.test(k) || !esObj(v)) throw 0;
    return d;
  }
  const importar = d => new Promise((ok, mal) => {
    const tx = bd.transaction('docs', 'readwrite'), s = tx.objectStore('docs');
    s.clear();
    for (const [k, v] of Object.entries(d.docs)) s.put(v, k);
    tx.oncomplete = () => recargar().then(() => { avisar(); ok(); }, mal);
    tx.onabort = () => mal(error(tx.error));
  });

  // En el teléfono abre el menú Compartir; en la computadora descarga el archivo.
  const archivos = {
    async save({ filename, data }) {
      const tipo = filename.endsWith('.csv') ? 'text/csv' : 'application/json';
      const file = new File([data], filename, { type: tipo });
      const tactil = matchMedia('(pointer:coarse)').matches;
      if (tactil && navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return; }
        catch (e) { if (e.name === 'AbortError') throw { code: 'declined' }; }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file); a.download = filename;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    },
  };
  const ultima = v => { try { if (v) localStorage.setItem('horas-extras-copia', v); return localStorage.getItem('horas-extras-copia') || ''; } catch { return ''; } };

  return { abrir, exportar, validar, importar, archivos, ultima };
})();
