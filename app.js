'use strict';

/* ───────── Configuración ───────── */
const CLAVE = 'mi-dinero-datos';
const CATEGORIAS = {
  ingreso: ['Uber', 'Didi', 'Otro trabajo', 'Otro ingreso'],
  gasto: ['Combustible', 'Comida', 'Compras', 'Salidas', 'Otros']
};
const PAGO_DEUDA = 'Pago de deuda';
const MONTO_MAXIMO = 99999999999; // en centavos

/* ───────── Datos ─────────
   Los montos se guardan en centavos (números enteros) para evitar errores de redondeo.
   Un pago de deuda es un gasto con "deudaId": así saldo y deuda nunca se desincronizan. */
let datos = { version: 1, movimientos: [], deudas: [] };
let bloqueado = false; // true si no se pueden leer los datos: no se sobrescriben

function cargar() {
  try {
    const texto = localStorage.getItem(CLAVE);
    if (texto === null) {
      datos = { version: 1, movimientos: [], deudas: [] };
    } else {
      const leido = JSON.parse(texto);
      if (!Array.isArray(leido.movimientos) || !Array.isArray(leido.deudas)) throw new Error('formato');
      datos = leido;
    }
    bloqueado = false;
  } catch (e) {
    bloqueado = true;
    mostrarAviso('No se pudieron leer tus datos guardados. Para protegerlos, la app no guardará cambios. Revisá que no estés en modo incógnito.');
  }
}

// Aplica un cambio y lo guarda. Si falla el guardado, no cambia nada.
function guardar(cambio) {
  if (bloqueado) return false;
  const copia = JSON.parse(JSON.stringify(datos));
  cambio(copia);
  try {
    localStorage.setItem(CLAVE, JSON.stringify(copia));
  } catch (e) {
    return false;
  }
  datos = copia;
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  return true;
}

/* ───────── Utilidades ───────── */
const $ = (selector) => document.querySelector(selector);
const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const formatoDinero = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
function dinero(centavos) {
  const n = Math.abs(centavos) / 100;
  const texto = Number.isInteger(n) ? formatoDinero.format(n)
    : n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (centavos < 0 ? '-$\u00a0' : '$\u00a0') + texto;
}

// Acepta 1500 · 1.500 · 1500,50 · 1.500,50 · 1500.50. Devuelve centavos o null.
function leerMonto(texto) {
  let t = String(texto).replace(/[\s$]/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d+([.,]\d{1,2})?$/.test(t)) t = t.replace(',', '.');
  else return null;
  const centavos = Math.round(Number(t) * 100);
  return centavos > 0 && centavos <= MONTO_MAXIMO ? centavos : null;
}
const montoEditable = (c) => (c % 100 ? (c / 100).toFixed(2).replace('.', ',') : String(c / 100));

// Fechas como texto AAAA-MM-DD en la hora local del teléfono
const aTexto = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const aFecha = (t) => { const [a, m, d] = t.split('-').map(Number); return new Date(a, m - 1, d); };
const hoy = () => aTexto(new Date());
const sumarDias = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const fechaLinda = (t) => aFecha(t).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });

/* ───────── Cálculos ───────── */
function totales(lista) {
  let ingresos = 0, gastos = 0;
  for (const m of lista) m.tipo === 'ingreso' ? (ingresos += m.monto) : (gastos += m.monto);
  return { ingresos, gastos, balance: ingresos - gastos };
}
const entre = (desde, hasta) => datos.movimientos.filter((m) => m.fecha >= desde && m.fecha <= hasta);
const pagosDe = (id) => datos.movimientos.filter((m) => m.deudaId === id);
const pagado = (id) => pagosDe(id).reduce((s, m) => s + m.monto, 0);
const pendiente = (deuda) => Math.max(0, deuda.monto - pagado(deuda.id));
const recientes = (lista) => [...lista].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.creado - a.creado);

function rango(tipo, base) {
  if (tipo === 'dia') return [base, base];
  if (tipo === 'semana') { // de lunes a domingo
    const lunes = sumarDias(base, -((base.getDay() + 6) % 7));
    return [lunes, sumarDias(lunes, 6)];
  }
  return [new Date(base.getFullYear(), base.getMonth(), 1), new Date(base.getFullYear(), base.getMonth() + 1, 0)];
}

/* ───────── Pantallas ───────── */
let vista = 'inicio';
let periodo = 'dia';
let referencia = new Date();
let limite = 50;
let instalador = null;

const tarjeta = (etiqueta, valor, clase = '') =>
  `<div class="tarjeta"><span class="etiqueta">${etiqueta}</span><span class="cifra ${clase}">${dinero(valor)}</span></div>`;

function listaMovimientos(lista, textoVacio) {
  if (!lista.length) return `<p class="tarjeta vacio">${textoVacio}</p>`;
  return `<ul class="lista">${lista.map((m) => `
    <li><button class="fila" data-accion="editar-mov" data-id="${esc(m.id)}">
      <span>${esc(m.categoria)}<small>${fechaLinda(m.fecha)}${m.nota ? ' · ' + esc(m.nota) : ''}</small></span>
      <strong class="${m.tipo === 'ingreso' ? 'verde' : 'rojo'}">${m.tipo === 'ingreso' ? '+' : '-'} ${dinero(m.monto)}</strong>
    </button></li>`).join('')}</ul>`;
}

const botonesRapidos = `<div class="dos">
  <button class="boton grande ingreso" data-accion="nuevo-ingreso"><b>＋</b>Agregar ingreso</button>
  <button class="boton grande gasto" data-accion="nuevo-gasto"><b>－</b>Agregar gasto</button></div>`;

const pantallas = {
  inicio() {
    const saldo = totales(datos.movimientos).balance;
    const [d, h] = rango('mes', new Date()).map(aTexto);
    const mes = totales(entre(d, h));
    const deuda = datos.deudas.reduce((s, x) => s + pendiente(x), 0);
    return `
      <section class="tarjeta saldo"><span class="etiqueta">Saldo disponible</span>
        <span class="cifra" id="saldo">${dinero(saldo)}</span></section>
      ${botonesRapidos}
      <h2>Este mes</h2>
      <div class="dos">${tarjeta('Ingresos', mes.ingresos, 'verde')}${tarjeta('Gastos', mes.gastos, 'rojo')}</div>
      ${tarjeta('Balance del mes (ingresos − gastos)', mes.balance, mes.balance < 0 ? 'rojo' : 'verde')}
      ${deuda ? tarjeta('Deudas pendientes (no se restan del saldo hasta que pagues)', deuda) : ''}
      <h2>Últimos movimientos</h2>
      ${listaMovimientos(recientes(datos.movimientos).slice(0, 5), 'Todavía no hay movimientos. Tocá un botón de arriba para empezar.')}
      ${instalador ? '<button class="boton secundario" data-accion="instalar">📲 Instalar en este celular</button>' : ''}`;
  },
  ingresos() { return pantallaTipo('ingreso'); },
  gastos() { return pantallaTipo('gasto'); },
  deudas() {
    const orden = [...datos.deudas].sort((a, b) =>
      (pendiente(a) === 0) - (pendiente(b) === 0) || (a.vence || '9999').localeCompare(b.vence || '9999'));
    const total = orden.reduce((s, x) => s + pendiente(x), 0);
    return `${tarjeta('Total pendiente', total, total ? 'rojo' : '')}
      <button class="boton" data-accion="nueva-deuda">＋ Agregar deuda</button>
      ${orden.length ? orden.map(tarjetaDeuda).join('') : '<p class="tarjeta vacio">No tenés deudas registradas.</p>'}`;
  },
  resumen() {
    const [inicio, fin] = rango(periodo, referencia);
    const desde = aTexto(inicio), hasta = aTexto(fin);
    const lista = entre(desde, hasta);
    const t = totales(lista);
    const corto = { day: 'numeric', month: 'short' };
    let titulo;
    if (periodo === 'dia') titulo = inicio.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    else if (periodo === 'semana') titulo = `${inicio.toLocaleDateString('es-AR', corto)} al ${fin.toLocaleDateString('es-AR', { ...corto, year: 'numeric' })}`;
    else titulo = inicio.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
    titulo = titulo.charAt(0).toUpperCase() + titulo.slice(1);

    const porCategoria = (tipo, nombre) => {
      const suma = {};
      lista.filter((m) => m.tipo === tipo).forEach((m) => { suma[m.categoria] = (suma[m.categoria] || 0) + m.monto; });
      const filas = Object.entries(suma).sort((a, b) => b[1] - a[1]);
      return filas.length ? `<h2>${nombre}</h2><ul class="lista">${filas.map(([c, v]) =>
        `<li class="fila"><span>${esc(c)}</span><strong>${dinero(v)}</strong></li>`).join('')}</ul>` : '';
    };

    return `
      <div class="pestanas">${[['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes']].map(([v, n]) =>
        `<button data-accion="periodo" data-id="${v}" aria-pressed="${periodo === v}">${n}</button>`).join('')}</div>
      <div class="periodo">
        <button data-accion="anterior" aria-label="Período anterior">‹</button>
        <strong id="rango">${titulo}</strong>
        <button data-accion="siguiente" aria-label="Período siguiente" ${hasta >= hoy() ? 'disabled' : ''}>›</button>
      </div>
      <div class="dos">${tarjeta('Ingresé', t.ingresos, 'verde')}${tarjeta('Gasté', t.gastos, 'rojo')}</div>
      ${tarjeta(t.balance < 0 ? 'Gasté de más (no hubo ahorro)' : 'Ahorré', Math.abs(t.balance), t.balance < 0 ? 'rojo' : 'verde')}
      ${porCategoria('ingreso', 'De dónde vino')}
      ${porCategoria('gasto', 'En qué se fue')}
      ${lista.length ? '' : '<p class="tarjeta vacio">No hay movimientos en este período.</p>'}`;
  }
};

function pantallaTipo(tipo) {
  const es = tipo === 'ingreso';
  const [d, h] = rango('mes', new Date()).map(aTexto);
  const lista = recientes(datos.movimientos.filter((m) => m.tipo === tipo));
  const mes = totales(entre(d, h));
  return `${tarjeta(es ? 'Ingresos de este mes' : 'Gastos de este mes', es ? mes.ingresos : mes.gastos, es ? 'verde' : 'rojo')}
    <button class="boton grande ${tipo}" data-accion="nuevo-${tipo}"><b>${es ? '＋' : '－'}</b>Agregar ${tipo}</button>
    <h2>Historial</h2>
    <p class="etiqueta">Tocá un registro para corregirlo o eliminarlo.</p>
    ${listaMovimientos(lista.slice(0, limite), es ? 'Todavía no registraste ingresos.' : 'Todavía no registraste gastos.')}
    ${lista.length > limite ? '<button class="boton secundario" data-accion="ver-mas">Ver más</button>' : ''}`;
}

function tarjetaDeuda(x) {
  const resta = pendiente(x);
  let clase = '', estado = 'Pendiente';
  if (!resta) { clase = 'pagada'; estado = '✓ Pagada'; }
  else if (x.vence && x.vence < hoy()) { clase = 'vencida'; estado = 'Vencida'; }
  else if (x.vence === hoy()) { clase = 'vencida'; estado = 'Vence hoy'; }
  const pagos = recientes(pagosDe(x.id));
  return `<article class="tarjeta deuda">
    <div><h3>${esc(x.nombre)}</h3><span class="estado ${clase}">${estado}</span>
      <span class="etiqueta">${x.vence ? 'Vencimiento: ' + fechaLinda(x.vence) : 'Sin vencimiento'}</span></div>
    <div><span class="etiqueta">Falta pagar</span><span class="cifra">${dinero(resta)}</span>
      <span class="etiqueta">Pagado ${dinero(pagado(x.id))} de ${dinero(x.monto)}</span></div>
    <progress max="${x.monto}" value="${Math.min(pagado(x.id), x.monto)}" aria-label="Avance del pago"></progress>
    ${resta ? `<button class="boton ingreso" data-accion="pagar" data-id="${esc(x.id)}">Registrar pago</button>` : ''}
    ${pagos.length ? listaMovimientos(pagos, '') : ''}
    <button class="boton secundario" data-accion="editar-deuda" data-id="${esc(x.id)}">Editar o eliminar deuda</button>
  </article>`;
}

function dibujar() {
  const titulos = { inicio: 'Mi Dinero', ingresos: 'Ingresos', gastos: 'Gastos', deudas: 'Deudas', resumen: 'Resumen' };
  $('#titulo').textContent = titulos[vista];
  $('#pantalla').innerHTML = pantallas[vista]();
  document.querySelectorAll('nav button').forEach((b) =>
    b.dataset.ir === vista ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
}

/* ───────── Formularios ───────── */
const dialogo = $('#dialogo');
const formulario = $('#formulario');
let alEnviar = null;

function abrirFormulario(titulo, campos, enviar, eliminar) {
  formulario.innerHTML = `<h2>${esc(titulo)}</h2>${campos}
    <p class="error" role="alert" hidden></p>
    <button type="submit" class="boton">Guardar</button>
    ${eliminar ? '<button type="button" class="boton peligro" data-form="eliminar">Eliminar</button>' : ''}
    <button type="button" class="boton secundario" data-form="cancelar">Cancelar</button>`;
  alEnviar = enviar;
  formulario.querySelector('[data-form=cancelar]').onclick = () => dialogo.close();
  if (eliminar) formulario.querySelector('[data-form=eliminar]').onclick = eliminar;
  dialogo.showModal();
  dialogo.scrollTop = 0;
}

const campoMonto = (valor = '', etiqueta = 'Monto ($)') =>
  `<label>${etiqueta}<input name="monto" inputmode="decimal" autocomplete="off" placeholder="0" value="${valor}"></label>`;
const campoFecha = (nombre, etiqueta, valor, maximo = '') =>
  `<label>${etiqueta}<input type="date" name="${nombre}" value="${valor}" ${maximo ? `max="${maximo}"` : ''}></label>`;
const campoNota = (valor = '') =>
  `<label>Nota (opcional)<input name="nota" maxlength="80" autocomplete="off" value="${esc(valor)}"></label>`;

function mostrarError(texto) {
  const p = formulario.querySelector('.error');
  p.textContent = texto;
  p.hidden = false;
  p.scrollIntoView({ block: 'nearest' });
}

function terminar(cambio, texto) {
  if (!guardar(cambio)) return mostrarError('No se pudo guardar. Revisá el espacio libre del celular.');
  dialogo.close();
  dibujar();
  avisar(texto);
}

function fechaValida(f) {
  if (!f) { mostrarError('Elegí una fecha.'); return false; }
  if (f > hoy()) { mostrarError('La fecha no puede ser futura.'); return false; }
  return true;
}

function formularioMovimiento(tipo, mov) {
  const esPago = Boolean(mov && mov.deudaId);
  const elegida = mov ? mov.categoria : '';
  const opciones = esPago ? '' : `<fieldset><legend>${tipo === 'ingreso' ? '¿De dónde vino?' : '¿En qué gastaste?'}</legend>
    <div class="opciones">${CATEGORIAS[tipo].map((c) =>
      `<label><input type="radio" name="categoria" value="${c}" ${c === elegida ? 'checked' : ''}><span>${c}</span></label>`).join('')}</div></fieldset>`;
  const titulo = esPago ? 'Corregir pago de deuda' : `${mov ? 'Corregir' : 'Nuevo'} ${tipo}`;

  abrirFormulario(titulo,
    campoMonto(mov ? montoEditable(mov.monto) : '') + opciones +
    campoFecha('fecha', 'Fecha', mov ? mov.fecha : hoy(), hoy()) + campoNota(mov ? mov.nota : ''),
    (v) => {
      const monto = leerMonto(v.monto);
      if (!monto) return mostrarError('Escribí un monto válido, mayor que cero. Ejemplo: 1500 o 1500,50');
      const categoria = esPago ? PAGO_DEUDA : v.categoria;
      if (!categoria) return mostrarError('Elegí una opción.');
      if (!fechaValida(v.fecha)) return;
      if (esPago) {
        const deuda = datos.deudas.find((x) => x.id === mov.deudaId);
        if (deuda && monto > deuda.monto - (pagado(deuda.id) - mov.monto)) return mostrarError('El pago supera lo que se debe.');
      }
      terminar((d) => {
        const cambios = { monto, categoria, fecha: v.fecha, nota: v.nota.trim() };
        if (mov) Object.assign(d.movimientos.find((m) => m.id === mov.id), cambios);
        else d.movimientos.push({ id: nuevoId(), tipo, creado: Date.now(), ...cambios });
      }, mov ? 'Cambios guardados' : tipo === 'ingreso' ? 'Ingreso guardado' : 'Gasto guardado');
    },
    mov && (() => {
      if (confirm(`¿Eliminar este registro de ${dinero(mov.monto)}?`))
        terminar((d) => { d.movimientos = d.movimientos.filter((m) => m.id !== mov.id); }, 'Registro eliminado');
    }));
}

function formularioDeuda(deuda) {
  abrirFormulario(deuda ? 'Editar deuda' : 'Nueva deuda',
    `<label>¿A quién o qué debés?<input name="nombre" maxlength="60" autocomplete="off" value="${deuda ? esc(deuda.nombre) : ''}"></label>` +
    campoMonto(deuda ? montoEditable(deuda.monto) : '', 'Monto total de la deuda ($)') +
    campoFecha('vence', 'Vencimiento (opcional)', deuda ? deuda.vence : ''),
    (v) => {
      const nombre = v.nombre.trim();
      const monto = leerMonto(v.monto);
      if (!nombre) return mostrarError('Escribí a quién o qué debés.');
      if (!monto) return mostrarError('Escribí un monto válido, mayor que cero.');
      if (deuda && monto < pagado(deuda.id)) return mostrarError(`Ya pagaste ${dinero(pagado(deuda.id))}: el total no puede ser menor.`);
      terminar((d) => {
        const cambios = { nombre, monto, vence: v.vence };
        if (deuda) Object.assign(d.deudas.find((x) => x.id === deuda.id), cambios);
        else d.deudas.push({ id: nuevoId(), ...cambios });
      }, 'Deuda guardada');
    },
    deuda && (() => {
      if (confirm(`¿Eliminar la deuda "${deuda.nombre}"? Los pagos ya hechos seguirán figurando como gastos.`))
        terminar((d) => { d.deudas = d.deudas.filter((x) => x.id !== deuda.id); }, 'Deuda eliminada');
    }));
}

function formularioPago(deuda) {
  const resta = pendiente(deuda);
  abrirFormulario(`Pago: ${deuda.nombre}`,
    `<p>Falta pagar <strong>${dinero(resta)}</strong>. El pago se anota como gasto y se descuenta de tu saldo.</p>` +
    campoMonto('', 'Monto pagado ($)') + campoFecha('fecha', 'Fecha del pago', hoy(), hoy()),
    (v) => {
      const monto = leerMonto(v.monto);
      if (!monto) return mostrarError('Escribí un monto válido, mayor que cero.');
      if (monto > resta) return mostrarError(`El pago no puede superar ${dinero(resta)}.`);
      if (!fechaValida(v.fecha)) return;
      terminar((d) => d.movimientos.push({
        id: nuevoId(), tipo: 'gasto', categoria: PAGO_DEUDA, monto, fecha: v.fecha,
        nota: deuda.nombre, deudaId: deuda.id, creado: Date.now()
      }), 'Pago registrado');
    });
}

/* ───────── Mensajes ───────── */
let reloj;
function avisar(texto) {
  const m = $('#mensaje');
  m.textContent = '✓ ' + texto;
  m.classList.add('visible');
  clearTimeout(reloj);
  reloj = setTimeout(() => m.classList.remove('visible'), 2200);
}
function mostrarAviso(texto) { $('#aviso').textContent = texto; $('#aviso').hidden = false; }

/* ───────── Eventos ───────── */
const acciones = {
  'nuevo-ingreso': () => formularioMovimiento('ingreso'),
  'nuevo-gasto': () => formularioMovimiento('gasto'),
  'editar-mov': (id) => { const m = datos.movimientos.find((x) => x.id === id); if (m) formularioMovimiento(m.tipo, m); },
  'nueva-deuda': () => formularioDeuda(),
  'editar-deuda': (id) => formularioDeuda(datos.deudas.find((x) => x.id === id)),
  pagar: (id) => formularioPago(datos.deudas.find((x) => x.id === id)),
  periodo: (id) => { periodo = id; referencia = new Date(); dibujar(); },
  anterior: () => mover(-1),
  siguiente: () => mover(1),
  'ver-mas': () => { limite += 50; dibujar(); },
  instalar: async () => { if (!instalador) return; instalador.prompt(); await instalador.userChoice; instalador = null; dibujar(); }
};

function mover(sentido) {
  const r = referencia;
  referencia = periodo === 'mes' ? new Date(r.getFullYear(), r.getMonth() + sentido, 1)
    : sumarDias(r, sentido * (periodo === 'semana' ? 7 : 1));
  dibujar();
}

document.addEventListener('click', (e) => {
  const boton = e.target.closest('button');
  if (!boton) return;
  if (boton.dataset.ir) { vista = boton.dataset.ir; limite = 50; referencia = new Date(); dibujar(); scrollTo(0, 0); }
  else if (boton.dataset.accion) acciones[boton.dataset.accion](boton.dataset.id);
});

formulario.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!dialogo.open) return; // evita guardar dos veces con un doble toque
  alEnviar(Object.fromEntries(new FormData(formulario)));
});

window.addEventListener('storage', (e) => { if (e.key === CLAVE || e.key === null) { dialogo.close(); cargar(); dibujar(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !dialogo.open) dibujar(); });
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); instalador = e; dibujar(); });
window.addEventListener('appinstalled', () => { instalador = null; dibujar(); });

cargar();
dibujar();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => mostrarAviso('No se pudo activar el modo sin Internet.'));
}
