// app.js - Lógica de UI, validaciones, registros y gestión de trabajadores

let currentValidatedWorkers = [];
let currentSearchMode = 'sctr'; // 'sctr', 'celeste', 'verde' o 'visita'
let isRegistering = false;
let listaDirectorioPropietarios = []; // Cache de residentes para la lupa (Visitas, Celestes, Verdes)
let mapaTitularesPorCasa = {}; // Cache de titular oficial (PROPIETARIO) por codigo_casa
let currentVisitaData = null;
let currentVisitaPropietario = null;

// Audio Feedback nativo con Web Audio API
function playAudioFeedback(isOk) {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (isOk) {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
      osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.1); // E5
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      osc.start();
      osc.stop(ctx.currentTime + 0.25);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, ctx.currentTime); // A3
      osc.frequency.setValueAtTime(164.81, ctx.currentTime + 0.12); // E3
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
    }

    // Cierra el contexto de audio liberando la memoria del teléfono
    setTimeout(() => {
      if (ctx.state !== 'closed') {
        ctx.close();
      }
    }, 400);

  } catch (e) { }
}

// Función para formatear fechas de "YYYY-MM-DD" a "DD de [mes]"
function formatearFechaTexto(fechaString) {
  if (!fechaString) return '---';
  const fecha = new Date(fechaString + 'T00:00:00');
  const opciones = { day: '2-digit', month: 'long' };
  return fecha.toLocaleDateString('es-PE', opciones).replace(/-/g, ' ');
}

// Cambio de pestañas (Validar / En Condominio / Inquilinos)
function switchTab(tab) {
  document.getElementById("tab-validar").classList.add("hidden");
  document.getElementById("tab-en-obra").classList.add("hidden");
  const tabInq = document.getElementById("tab-inquilinos");
  if (tabInq) tabInq.classList.add("hidden");

  const inactivoNavCls = "flex flex-col items-center justify-center gap-1 text-slate-800 font-extrabold text-xs transition-colors";
  const activoNavCls = "flex flex-col items-center justify-center gap-1 text-blue-700 font-black text-xs transition-colors";

  const btnVal = document.getElementById("navBtnValidar");
  const btnObra = document.getElementById("navBtnEnObra");
  const btnInq = document.getElementById("navBtnInquilinos");
  const appHeader = document.getElementById("appHeader");

  if (btnVal) btnVal.className = inactivoNavCls;
  if (btnObra) btnObra.className = inactivoNavCls + " relative";
  if (btnInq) btnInq.className = inactivoNavCls;

  if (tab === 'validar') {
    if (appHeader) appHeader.classList.remove("hidden");
    document.getElementById("tab-validar").classList.remove("hidden");
    if (btnVal) btnVal.className = activoNavCls;
  } else if (tab === 'en-obra') {
    if (appHeader) appHeader.classList.add("hidden");
    document.getElementById("tab-en-obra").classList.remove("hidden");
    if (btnObra) btnObra.className = activoNavCls + " relative";

    // Restablecer buscador de texto
    const searchInput = document.getElementById("searchEnObra");
    if (searchInput) searchInput.value = "";

    // Restablecer filtro de categoría a 'TODOS'
    setFiltroEnObra('TODOS');

    cargarTrabajadoresEnObra();
  } else if (tab === 'inquilinos') {
    if (appHeader) appHeader.classList.add("hidden");
    if (tabInq) tabInq.classList.remove("hidden");
    if (btnInq) btnInq.className = activoNavCls;

    cargarInquilinosGarita(false);
  }
}

// Modos de búsqueda: Obras (SCTR), Celestes, Verdes, Visitas
function setSearchMode(mode) {
  currentSearchMode = mode;
  const input = document.getElementById("dniInput");
  const btnSctr = document.getElementById("btnModoSctr");
  const btnCeleste = document.getElementById("btnModoCeleste");
  const btnVerde = document.getElementById("btnModoVerde");
  const btnVisita = document.getElementById("btnModoVisita");
  const lbl = document.getElementById("lblSearchInput");
  const btnText = document.getElementById("btnValidarText");
  const resultadoContainer = document.getElementById("resultadoContainer");

  if (resultadoContainer) {
    resultadoContainer.classList.add("hidden");
    resultadoContainer.innerHTML = "";
  }

  const clsInactivo = "py-2.5 px-1.5 rounded-lg text-[11px] font-black transition-all flex items-center justify-center gap-1 bg-transparent text-slate-800 hover:text-black";

  btnSctr.className = clsInactivo;
  btnCeleste.className = clsInactivo;
  btnVerde.className = clsInactivo;
  if (btnVisita) btnVisita.className = clsInactivo;

  if (mode === 'sctr') {
    btnSctr.className = "py-2.5 px-1.5 rounded-lg text-[11px] font-black transition-all flex items-center justify-center gap-1 bg-blue-600 text-white shadow-md shadow-blue-600/20";
    lbl.innerText = "Ingrese DNI del trabajador";
    input.placeholder = "Escriba DNI aquí...";
    input.removeAttribute("maxlength");
    input.value = "";
    btnText.innerText = "Validar";

  } else if (mode === 'celeste') {
    btnCeleste.className = "py-2.5 px-1.5 rounded-lg text-[11px] font-black transition-all flex items-center justify-center gap-1 bg-sky-500 text-white shadow-md shadow-sky-500/20";
    lbl.innerText = "Ingrese código de carnet";
    input.value = "C";
    input.placeholder = "C2, C10...";
    input.removeAttribute("maxlength");
    btnText.innerText = "Validar";

  } else if (mode === 'verde') {
    btnVerde.className = "py-2.5 px-1.5 rounded-lg text-[11px] font-black transition-all flex items-center justify-center gap-1 bg-emerald-600 text-white shadow-md shadow-emerald-600/20";
    lbl.innerText = "Ingrese código de carnet";
    input.value = "V";
    input.placeholder = "V2, V10...";
    input.removeAttribute("maxlength");
    btnText.innerText = "Validar";

  } else if (mode === 'visita') {
    if (btnVisita) {
      btnVisita.className = "py-2.5 px-1.5 rounded-lg text-[11px] font-black transition-all flex items-center justify-center gap-1 bg-purple-600 text-white shadow-md shadow-purple-600/20";
    }
    lbl.innerText = "Ingrese DNI de la visita";
    input.value = "";
    input.placeholder = "Escriba DNI aquí...";
    input.setAttribute("maxlength", "16");
    btnText.innerText = "Validar";
  }

  input.focus();
}

// Extrae el nombre del titular (PROPIETARIO) desde la relación directorio -> residentes
function obtenerTitularDeCasa(dirObj, codigoCasa, fallbackText = null) {
  const res = dirObj?.residentes;
  if (Array.isArray(res) && res.length > 0) {
    const activos = res.filter(r => r.activo !== false);
    const lista = activos.length > 0 ? activos : res;
    const titular = lista.find(r => (r.parentesco || '').toUpperCase() === 'PROPIETARIO') || lista[0];
    if (titular?.nombre_completo && titular.nombre_completo.trim() !== '') {
      return titular.nombre_completo.trim();
    }
  }
  return fallbackText !== null ? fallbackText : (codigoCasa ? `Casa ${codigoCasa}` : null);
}

// Búsqueda y Validación en Supabase
async function validarDNI() {
  const input = document.getElementById("dniInput");
  const query = input.value.trim();

  if (!query || !supabaseClient) return;

  if (currentSearchMode === 'visita') {
    await validarVisitaPorDNI(query);
    return;
  }

  let workersList = [];

  if (currentSearchMode === 'sctr') {
    // 1. BÚSQUEDA SCTR (Por DNI)
    const { data: workersData } = await supabaseClient
      .from('trabajadores_sctr')
      .select('*, directorio ( residentes ( nombre_completo, parentesco, activo ) )')
      .eq('dni', query);

    if (workersData && workersData.length > 0) {
      workersList = workersData.map(worker => ({
        ...worker,
        propietario: obtenerTitularDeCasa(worker.directorio, worker.codigo_casa, "No asignado"),
        tipo_registro: 'SCTR'
      }));
    }
  } else if (currentSearchMode === 'celeste' || currentSearchMode === 'verde') {
    const esVerde = (currentSearchMode === 'verde');
    const tabla = esVerde ? 'trabajadores_verdes' : 'trabajadores_particulares';
    const tipoRegistro = esVerde ? 'VERDE' : 'CELESTE';

    // BÚSQUEDA CELESTES / VERDES (Datos del carnet + Top 3 Casas Frecuentes del Historial)
    const [{ data: workersData }, { data: historialCarnet }] = await Promise.all([
      supabaseClient
        .from(tabla)
        .select('codigo_fotocheck, dni, nombre_completo')
        .eq('codigo_fotocheck', query)
        .limit(1),
      supabaseClient
        .from('historial_ingresos')
        .select('codigo_casa, propietario')
        .eq('codigo_carnet', query)
        .not('codigo_casa', 'is', null)
        .order('created_at', { ascending: false })
        .limit(100)
    ]);

    if (workersData && workersData.length > 0) {
      workersList = construirTop3YComodin(workersData[0], historialCarnet || [], tipoRegistro);
    }
  }

  renderResultadoCard(workersList, query);
}

function construirTop3YComodin(datosBase, historialRows, tipoRegistro) {
  const lista = [];
  const conteoCasas = {};

  historialRows.forEach(h => {
    const cod = (h.codigo_casa || '').trim().toUpperCase();
    const prop = (h.propietario || '').trim();
    if (!cod || !prop || prop === 'Sin casa asignada') return;

    if (!conteoCasas[cod]) {
      const titularOficial = mapaTitularesPorCasa[cod] || prop;
      conteoCasas[cod] = { codigo_casa: cod, propietario: titularOficial, veces: 0 };
    }
    conteoCasas[cod].veces++;
  });

  const top3Frecuentes = Object.values(conteoCasas)
    .sort((a, b) => b.veces - a.veces)
    .slice(0, 3);

  top3Frecuentes.forEach(item => {
    lista.push({
      dni: datosBase.dni || '---',
      nombre_completo: datosBase.nombre_completo,
      codigo_casa: item.codigo_casa,
      propietario: item.propietario,
      codigo_fotocheck: datosBase.codigo_fotocheck,
      tipo_registro: tipoRegistro,
      es_comodin: false,
      veces_ingreso: item.veces
    });
  });

  // Al final insertamos la opción con Lupa / Sin casa asignada
  lista.push({
    dni: datosBase.dni || '---',
    nombre_completo: datosBase.nombre_completo,
    codigo_casa: null,
    propietario: "Sin casa asignada",
    codigo_fotocheck: datosBase.codigo_fotocheck,
    tipo_registro: tipoRegistro,
    es_comodin: true
  });

  return lista;
}

function togglePlaca(index) {
  const contenedor = document.getElementById(`contenedorPlaca_${index}`);
  const input = document.getElementById(`placaInput_${index}`);
  if (contenedor) {
    contenedor.classList.toggle('hidden');
    if (!contenedor.classList.contains('hidden') && input) {
      input.focus();
    }
  }
}

function calcularDiasRestantesSctr(fechaVencimiento, hoy) {
  const [vYear, vMonth, vDay] = fechaVencimiento.split('-');
  const vencimiento = new Date(vYear, vMonth - 1, vDay);
  const diffMs = vencimiento - hoy;
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

function formatearTiempoVencido(diasVencidos) {
  if (diasVencidos <= 1) return 'hace 1 día';
  if (diasVencidos < 30) return `hace ${diasVencidos} días`;
  if (diasVencidos < 365) {
    const meses = Math.floor(diasVencidos / 30);
    const restoDias = diasVencidos % 30;
    const textoMes = `${meses} ${meses === 1 ? 'mes' : 'meses'}`;
    return restoDias > 0
      ? `hace ${textoMes} y ${restoDias} ${restoDias === 1 ? 'día' : 'días'}`
      : `hace ${textoMes}`;
  }
  const anios = Math.floor(diasVencidos / 365);
  return `hace más de ${anios} ${anios === 1 ? 'año' : 'años'}`;
}

function renderResultadoCard(workersList, query) {
  const container = document.getElementById("resultadoContainer");
  container.innerHTML = "";
  container.classList.remove("hidden");

  // CASO 1: NO REGISTRADO
  if (!workersList || workersList.length === 0) {
    playAudioFeedback(false);

    let tipoTexto = 'DNI';
    if (currentSearchMode === 'celeste') tipoTexto = 'Fotocheck Celeste';
    if (currentSearchMode === 'verde') tipoTexto = 'Fotocheck Verde';

    container.innerHTML = `
      <div class="bg-red-50 border-2 border-red-500 rounded-2xl p-5 space-y-3 shadow-md animate-pop">
        <div class="flex items-center gap-2.5 text-red-800">
          <div class="w-8 h-8 rounded-full bg-red-600 text-white flex items-center justify-center font-black text-lg">✕</div>
          <div>
            <h3 class="font-black text-base text-red-950 uppercase tracking-wide">NO REGISTRADO</h3>
          </div>
        </div>
        <p class="text-xs text-red-900 bg-red-100 p-3 rounded-xl border border-red-200 font-medium">
          El ${tipoTexto} <b>${query}</b> no se encuentra registrado en el sistema. Acceso denegado.
        </p>
      </div>
    `;
    return;
  }

  playAudioFeedback(true);

  const nombreTrabajador = workersList[0].nombre_completo;
  const tipoRegistro = workersList[0].tipo_registro; // 'SCTR', 'CELESTE' o 'VERDE'
  const now = new Date();
  const hoy = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  // En OBRAS (SCTR), priorizamos siempre los vigentes arriba y los vencidos abajo
  if (tipoRegistro === 'SCTR') {
    workersList = [...workersList].sort((a, b) => {
      const diasA = calcularDiasRestantesSctr(a.fecha_vencimiento, hoy);
      const diasB = calcularDiasRestantesSctr(b.fecha_vencimiento, hoy);
      const vigA = Boolean(a.activo && diasA >= 0);
      const vigB = Boolean(b.activo && diasB >= 0);
      if (vigA !== vigB) return vigA ? -1 : 1;
      return diasB - diasA;
    });
  }

  currentValidatedWorkers = workersList;

  let badgeHeaderHtml = '';
  if (tipoRegistro === 'SCTR') {
    badgeHeaderHtml = `
      <span class="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase mb-1 border bg-blue-100 text-blue-800 border-blue-300">
        👷‍♂️ Personal de Obra
      </span>
    `;
  }

  let htmlContent = `
    <div class="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-md animate-pop">
      <div class="text-center border-b border-slate-100 pb-3">
        ${badgeHeaderHtml}
        <span class="text-slate-900 font-black text-lg leading-tight block">${nombreTrabajador}</span>
      </div>
      <h3 class="text-center font-bold text-[13px] text-slate-800">¿A qué casa ingresa hoy?</h3>
      <div class="space-y-3">
  `;

  workersList.forEach((worker, index) => {
    // A: CELESTE o VERDE (comparten Top 3 casas frecuentes + Lupa opcional)
    if (tipoRegistro === 'CELESTE' || tipoRegistro === 'VERDE') {
      htmlContent += worker.es_comodin
        ? renderComodinConLupaCard(index, tipoRegistro)
        : renderTarjetaFrecuenteWorker(worker, index, tipoRegistro);
    // B: SCTR (OBRAS)
    } else {
      const diasRestantes = calcularDiasRestantesSctr(worker.fecha_vencimiento, hoy);

      if (worker.activo && diasRestantes >= 0) {
        const badgeDiasText = diasRestantes === 0
          ? "Vence hoy"
          : (diasRestantes === 1 ? "Vence mañana" : `Vence en ${diasRestantes} días`);
        htmlContent += `
          <div class="bg-emerald-50/50 border border-emerald-200 rounded-xl p-3.5 space-y-2">
            <div class="flex items-center gap-2">
              <span class="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-sm"></span>
              <span class="font-extrabold text-[13px] text-emerald-950">${worker.propietario}</span>
            </div>
            <p class="text-[11px] text-emerald-700 font-bold ml-4">SCTR Vigente (${badgeDiasText})</p>
            <div class="flex justify-end mb-2 mt-1">
              <button onclick="togglePlaca(${index})" class="w-1/2 bg-white border-2 border-emerald-600 text-emerald-900 font-extrabold py-2 px-2 rounded-lg text-[10px] flex items-center justify-center gap-1.5 shadow-sm active:bg-emerald-100 active:scale-95 transition-all uppercase tracking-wide">
                <img src="iconos/carro.svg" class="w-4 h-4" style="filter: invert(32%) sepia(80%) saturate(1200%) hue-rotate(120deg) brightness(92%) contrast(98%);" alt="Auto">
                AGREGAR PLACA
              </button>
            </div>
            <div id="contenedorPlaca_${index}" class="hidden mb-3 transition-all">
              <input type="text" id="placaInput_${index}" placeholder="PLACA (ABC123)" class="w-full bg-white border-2 border-emerald-600 rounded-lg px-3 py-2.5 text-center text-sm font-black text-slate-900 placeholder-slate-400 focus:bg-emerald-50 focus:outline-none uppercase tracking-widest shadow-inner">
            </div>
            <button id="btnIngreso_${index}" onclick="confirmarIngreso(${index}, this)" class="w-full bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white font-extrabold py-2.5 rounded-lg shadow-sm shadow-emerald-600/20 text-xs transition-all tracking-wide uppercase disabled:opacity-60 disabled:cursor-not-allowed">
              REGISTRAR INGRESO
            </button>
          </div>
        `;
      } else {
        const textoVencido = diasRestantes < 0
          ? `SCTR Vencido (${formatearTiempoVencido(Math.abs(diasRestantes))})`
          : 'SCTR Inactivo';
        htmlContent += `
          <div class="bg-red-50/50 border border-red-200 rounded-xl p-3.5 space-y-2 opacity-90">
            <div class="flex items-center gap-2">
              <span class="w-2.5 h-2.5 rounded-full bg-red-500 shadow-sm"></span>
              <span class="font-extrabold text-[13px] text-red-950">${worker.propietario}</span>
            </div>
            <p class="text-[11px] text-red-700 font-bold ml-4">${textoVencido}</p>
            <button disabled class="w-full bg-slate-200 text-slate-400 font-extrabold py-2.5 rounded-lg text-xs tracking-wide cursor-not-allowed uppercase">
              ACCESO DENEGADO
            </button>
          </div>
        `;
      }
    }
  });

  htmlContent += `</div></div>`;
  container.innerHTML = htmlContent;
}

function renderComodinConLupaCard(index, tipoRegistro) {
  const esVerde = (tipoRegistro === 'VERDE');
  const contexto = esVerde ? 'verde' : 'celeste';
  const sufijoId = esVerde ? 'Verde' : 'Celeste';
  const boxCls = esVerde ? 'bg-emerald-50 border-emerald-400 text-emerald-700' : 'bg-sky-50 border-sky-400 text-sky-700';
  const btnQuitarCls = esVerde ? 'text-emerald-800 border-emerald-300 hover:bg-emerald-100' : 'text-sky-800 border-sky-300 hover:bg-sky-100';
  const focusBorder = esVerde ? 'focus:border-emerald-600' : 'focus:border-sky-600';

  const tituloOtraCasa = index > 0
    ? `<div class="flex items-center justify-between px-1 pt-2">
         <span class="text-[11px] font-extrabold uppercase tracking-wider text-amber-800">¿Va a otra casa?</span>
       </div>`
    : '';

  return `
    ${tituloOtraCasa}
    <div id="${contexto}ComodinCard_${index}" class="bg-amber-50 border-2 border-amber-300 border-dashed rounded-xl p-3.5 space-y-2.5 mb-2">
      <div id="${contexto}DefaultHeader_${index}" class="flex items-center gap-2">
        <span class="w-2.5 h-2.5 rounded-full bg-amber-500 shadow-sm"></span>
        <span class="font-extrabold text-[13px] text-amber-900">Sin casa asignada</span>
      </div>

      <!-- Caja cuando se elige una casa desde la lupa -->
      <div id="${contexto}PropietarioSeleccionadoBox" class="hidden ${boxCls} border-2 rounded-xl p-2.5 flex items-center justify-between gap-2">
        <div class="min-w-0">
          <span class="text-[10px] font-black uppercase block">✓ Casa asignada</span>
          <strong id="${contexto}NombrePropietarioElegido" class="text-xs font-black text-slate-900 block leading-snug break-words"></strong>
        </div>
        <button type="button" onclick="cambiarPropietarioLupa('${contexto}')"
          class="text-[11px] font-extrabold bg-white border ${btnQuitarCls} px-2.5 py-1 rounded-lg shrink-0">
          Quitar
        </button>
      </div>

      <!-- Selector de dirección cuando el residente tiene 2 o más casas -->
      <div id="${contexto}SelectorCasaMultipleBox" class="hidden"></div>

      <!-- Buscador con Lupa opcional -->
      <div id="${contexto}BuscadorPropietarioWrapper" class="space-y-1.5">
        <div class="relative">
          <input type="text" id="inputBuscarPropietario${sufijoId}" oninput="filtrarPropietariosLupa('${contexto}')" autocomplete="off"
            placeholder="Buscar propietario, cónyuge o familiar..."
            class="w-full bg-white border-2 border-amber-300 ${focusBorder} rounded-xl pl-9 pr-8 py-2 text-xs text-slate-900 font-bold placeholder-slate-400 focus:outline-none shadow-sm">
          <svg class="w-4 h-4 text-slate-400 absolute left-3 top-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path>
          </svg>
          <button type="button" id="btnLimpiarLupa${sufijoId}" onclick="limpiarLupaPropietario('${contexto}')"
            class="hidden absolute right-2 top-1.5 p-1 text-slate-400 hover:text-slate-700 text-xs">
            ✕
          </button>
        </div>
        <div id="listaResultadosPropietarios${sufijoId}" class="max-h-44 overflow-y-auto bg-white border border-slate-300 rounded-xl divide-y divide-slate-100 shadow-inner hidden"></div>
      </div>

      <div class="flex justify-end mb-2 mt-1">
        <button onclick="togglePlaca(${index})" class="w-1/2 bg-white border-2 border-amber-500 text-amber-900 font-extrabold py-2 px-2 rounded-lg text-[10px] flex items-center justify-center gap-1.5 shadow-sm active:bg-amber-100 active:scale-95 transition-all uppercase tracking-wide">
          <img src="iconos/carro.svg" class="w-4 h-4" style="filter: invert(41%) sepia(85%) saturate(1021%) hue-rotate(1deg) brightness(97%) contrast(93%);" alt="Auto">
          AGREGAR PLACA
        </button>
      </div>
      <div id="contenedorPlaca_${index}" class="hidden mb-3 transition-all">
        <input type="text" id="placaInput_${index}" placeholder="PLACA (ABC123)" class="w-full bg-white border-2 border-amber-500 rounded-lg px-3 py-2.5 text-center text-sm font-black text-slate-900 placeholder-slate-400 focus:bg-amber-50 focus:outline-none uppercase tracking-widest shadow-inner">
      </div>
      <button id="btnIngreso_${index}" onclick="confirmarIngreso(${index}, this)" class="w-full bg-amber-500 hover:bg-amber-600 active:scale-[0.98] text-amber-950 font-extrabold py-2.5 rounded-lg shadow-sm shadow-amber-500/30 text-xs transition-all tracking-wide uppercase disabled:opacity-60 disabled:cursor-not-allowed">
        REGISTRAR INGRESO
      </button>
    </div>
  `;
}

function renderTarjetaFrecuenteWorker(worker, index, tipoRegistro) {
  const esVerde = (tipoRegistro === 'VERDE');
  const tituloCls = esVerde ? 'text-emerald-800' : 'text-sky-800';
  const badgeCls = esVerde ? 'text-emerald-700 bg-emerald-100 border-emerald-200' : 'text-sky-700 bg-sky-100 border-sky-200';
  const cardCls = esVerde ? 'bg-emerald-50/60 border-emerald-200' : 'bg-sky-50/60 border-sky-200';
  const dotCls = esVerde ? 'bg-emerald-500' : 'bg-sky-500';
  const textCls = esVerde ? 'text-emerald-950' : 'text-sky-950';
  const btnPlacaCls = esVerde ? 'border-emerald-600 text-emerald-900 active:bg-emerald-100' : 'border-blue-600 text-blue-800 active:bg-blue-50';
  const inputPlacaCls = esVerde ? 'border-emerald-600 focus:bg-emerald-50' : 'border-blue-600 focus:bg-blue-50';
  const filtroImg = esVerde
    ? 'filter: invert(32%) sepia(80%) saturate(1200%) hue-rotate(120deg) brightness(92%) contrast(98%);'
    : 'filter: invert(27%) sepia(91%) saturate(2352%) hue-rotate(213deg) brightness(93%) contrast(97%);';
  const btnRegCls = esVerde ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/20' : 'bg-sky-600 hover:bg-sky-700 shadow-sky-600/20';

  const tituloHtml = index === 0
    ? `<div class="flex items-center justify-between px-1">
         <span class="text-[11px] font-extrabold uppercase tracking-wider ${tituloCls}">Casas frecuentes (Top 3)</span>
       </div>`
    : '';
  const badgeVeces = worker.veces_ingreso > 0
    ? `<span class="text-[10px] font-bold ${badgeCls} border px-2 py-0.5 rounded-full shrink-0">${worker.veces_ingreso} ${worker.veces_ingreso === 1 ? 'ingreso' : 'ingresos'}</span>`
    : '';

  return `
    ${tituloHtml}
    <div class="${cardCls} border rounded-xl p-3.5 space-y-2">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <span class="w-2.5 h-2.5 rounded-full ${dotCls} shadow-sm shrink-0"></span>
          <span class="font-extrabold text-[13px] ${textCls} leading-snug break-words">${worker.propietario}</span>
        </div>
        ${badgeVeces}
      </div>
      <div class="flex justify-end mb-2 mt-1">
        <button onclick="togglePlaca(${index})" class="w-1/2 bg-white border-2 ${btnPlacaCls} font-extrabold py-2 px-2 rounded-lg text-[10px] flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all uppercase tracking-wide">
          <img src="iconos/carro.svg" class="w-4 h-4" style="${filtroImg}" alt="Auto">
          AGREGAR PLACA
        </button>
      </div>
      <div id="contenedorPlaca_${index}" class="hidden mb-3 transition-all">
        <input type="text" id="placaInput_${index}" placeholder="PLACA (ABC123)" class="w-full bg-white border-2 ${inputPlacaCls} rounded-lg px-3 py-2.5 text-center text-sm font-black text-slate-900 placeholder-slate-400 focus:outline-none uppercase tracking-widest shadow-inner">
      </div>
      <button id="btnIngreso_${index}" onclick="confirmarIngreso(${index}, this)" class="w-full ${btnRegCls} active:scale-[0.98] text-white font-extrabold py-2.5 rounded-lg shadow-sm text-xs transition-all tracking-wide uppercase disabled:opacity-60 disabled:cursor-not-allowed">
        REGISTRAR INGRESO
      </button>
    </div>
  `;
}

// Confirmar e insertar registro de ingreso
async function confirmarIngreso(index, btnElement) {
  if (isRegistering) return;
  if (!currentValidatedWorkers || currentValidatedWorkers.length === 0 || !supabaseClient) return;

  isRegistering = true;

  const allActionBtns = document.querySelectorAll('[id^="btnIngreso_"]');
  allActionBtns.forEach(btn => {
    btn.disabled = true;
  });

  let originalBtnHtml = "";
  if (btnElement) {
    originalBtnHtml = btnElement.innerHTML;
    btnElement.innerHTML = `
      <span class="inline-flex items-center justify-center gap-2">
        <svg class="animate-spin h-3.5 w-3.5 text-current" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
          <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
          <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path>
        </svg>
        REGISTRANDO...
      </span>
    `;
  }

  const container = document.getElementById("resultadoContainer");
  const data = currentValidatedWorkers[index];
  const esCeleste = data.tipo_registro === 'CELESTE';

  const placaInput = document.getElementById(`placaInput_${index}`);
  const placaValue = placaInput && !placaInput.parentElement.classList.contains('hidden') && placaInput.value.trim() !== ""
    ? placaInput.value.trim().toUpperCase()
    : null;

  const textoObservacion = data.tipo_registro === 'CELESTE' ? 'CELESTE' : (data.tipo_registro === 'VERDE' ? 'VERDE' : 'OBRAS');

  try {
    const { error } = await supabaseClient
      .from('historial_ingresos')
      .insert([{
        dni: data.dni,
        nombre_trabajador: data.nombre_completo,
        codigo_casa: data.codigo_casa,
        propietario: data.propietario,
        codigo_carnet: (esCeleste || data.tipo_registro === 'VERDE') ? data.codigo_fotocheck : null,
        estado: 'PERMITIDO',
        observaciones: textoObservacion,
        placa: placaValue
      }]);

    if (error) throw error;

    // Animación de Éxito
    container.innerHTML = `
      <div class="${esCeleste ? 'bg-sky-600' : 'bg-emerald-600'} text-white rounded-2xl p-6 text-center space-y-3 shadow-xl animate-pop">
        <div class="w-20 h-20 bg-white ${esCeleste ? 'text-sky-600' : 'text-emerald-600'} rounded-full flex items-center justify-center mx-auto shadow-md">
          <svg class="w-12 h-12 animate-bounce" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="4" d="M5 13l4 4L19 7"></path>
          </svg>
        </div>
        <h2 class="text-2xl font-black tracking-wider uppercase">¡REGISTRADO!</h2>
      </div>
    `;

    setTimeout(() => {
      if (currentSearchMode === 'celeste') {
        document.getElementById("dniInput").value = "C";
      } else if (currentSearchMode === 'verde') {
        document.getElementById("dniInput").value = "V";
      } else {
        document.getElementById("dniInput").value = "";
      }
      container.classList.add("hidden");
      currentValidatedWorkers = [];
      document.getElementById("dniInput").focus();
      cargarTrabajadoresEnObra();
      isRegistering = false;
    }, 1400);

  } catch (err) {
    console.error("Error al registrar ingreso:", err);
    alert("Ocurrió un error al registrar el ingreso. Intente nuevamente.");
    isRegistering = false;
    allActionBtns.forEach(btn => {
      btn.disabled = false;
    });
    if (btnElement) {
      btnElement.innerHTML = originalBtnHtml;
    }
  }
}

let currentCategoryFilter = 'TODOS'; // 'TODOS', 'OBRAS', 'CELESTE', 'VERDE', 'VISITA'

// ==================== MÓDULO DE VISITAS (DNI + LUPA PROPIETARIOS) ====================

async function cargarDirectorioPropietarios() {
  if (!supabaseClient) return;
  try {
    let acumulados = [];
    let desde = 0;
    const chunk = 1000;
    let continuar = true;

    while (continuar) {
      const { data, error } = await supabaseClient
        .from('residentes')
        .select('codigo_casa, nombre_completo, parentesco, directorio ( Ubicacion, Zona )')
        .eq('activo', true)
        .order('nombre_completo', { ascending: true })
        .range(desde, desde + chunk - 1);

      if (error || !data || data.length === 0) {
        continuar = false;
      } else {
        acumulados = acumulados.concat(data);
        if (data.length < chunk) {
          continuar = false;
        } else {
          desde += chunk;
        }
      }
    }

    // Obtener el titular oficial (PROPIETARIO) de cada casa directamente desde residentes
    const titularesPorCasa = {};
    acumulados.forEach(r => {
      if ((r.parentesco || '').toUpperCase().trim() === 'PROPIETARIO' && r.nombre_completo && r.codigo_casa) {
        const codNorm = r.codigo_casa.trim().toUpperCase();
        titularesPorCasa[r.codigo_casa] = r.nombre_completo.trim();
        titularesPorCasa[codNorm] = r.nombre_completo.trim();
      }
    });
    mapaTitularesPorCasa = titularesPorCasa;

    // Agrupar por residente para que si tiene 2 o más casas aparezca una sola vez en la lupa
    const gruposMap = {};
    acumulados
      .filter(r => r.nombre_completo && r.nombre_completo.trim() !== '')
      .forEach(r => {
        const nombre = r.nombre_completo.trim();
        const parentesco = (r.parentesco || '').toUpperCase().trim();
        const titular = titularesPorCasa[r.codigo_casa] || '';
        const ubic = (r.directorio?.Ubicacion || '').trim();
        const zona = (r.directorio?.Zona || '').trim();
        const ubicacionTexto = [ubic, zona].filter(Boolean).join(' - ') || `Casa ${r.codigo_casa}`;

        const clave = `${nombre.toUpperCase()}|${parentesco}`;
        if (!gruposMap[clave]) {
          gruposMap[clave] = {
            Propietario: nombre,
            Parentesco: parentesco,
            Titular: titular,
            Casas: []
          };
        }
        if (!gruposMap[clave].Casas.some(c => c.Codigo === r.codigo_casa)) {
          gruposMap[clave].Casas.push({
            Codigo: r.codigo_casa,
            UbicacionTexto: ubicacionTexto
          });
        }
      });

    listaDirectorioPropietarios = Object.values(gruposMap).map((g, idx) => ({
      ...g,
      idGrupo: idx
    }));
  } catch (e) {
    console.error("Error cargando residentes:", e);
  }
}

async function validarVisitaPorDNI(dni) {
  const container = document.getElementById("resultadoContainer");
  const btnValidar = document.getElementById("btnValidar");
  const btnText = document.getElementById("btnValidarText");

  if (!/^\d{8,16}$/.test(dni)) {
    playAudioFeedback(false);
    container.classList.remove("hidden");
    container.innerHTML = `
      <div class="bg-red-50 border-2 border-red-500 rounded-2xl p-4 space-y-2 shadow-md animate-pop">
        <div class="flex items-center gap-2 text-red-800">
          <div class="w-7 h-7 rounded-full bg-red-600 text-white flex items-center justify-center font-black text-sm">✕</div>
          <h3 class="font-black text-sm text-red-950 uppercase">DOCUMENTO INVÁLIDO</h3>
        </div>
        <p class="text-xs text-red-900 font-semibold">El documento debe tener entre 8 y 16 dígitos numéricos.</p>
      </div>
    `;
    return;
  }

  if (btnValidar) btnValidar.disabled = true;
  if (btnText) btnText.innerText = "Buscando...";

  try {
    // 1. Buscar primero en la tabla 'public.padron_dni' de Supabase (0 créditos de API)
    const { data: visitaEnSupabase, error: errSupa } = await supabaseClient
      .from('padron_dni')
      .select('dni, nombres, apellido_paterno, apellido_materno, codigo_casa, directorio ( residentes ( nombre_completo, parentesco, activo ) )')
      .eq('dni', dni)
      .maybeSingle();

    if (!errSupa && visitaEnSupabase) {
      renderVisitaCard({
        dni: visitaEnSupabase.dni,
        nombres: visitaEnSupabase.nombres,
        apellido_paterno: visitaEnSupabase.apellido_paterno,
        apellido_materno: visitaEnSupabase.apellido_materno || '',
        codigo_casa: visitaEnSupabase.codigo_casa,
        propietario: obtenerTitularDeCasa(visitaEnSupabase.directorio, visitaEnSupabase.codigo_casa, null)
      });
      return;
    }

    // Si tiene más de 8 dígitos (ej. Carnet de Extranjería de 9 a 16 dígitos),
    // no consultamos RENIEC para no gastar créditos y abrimos directo el registro manual
    if (dni.length !== 8) {
      renderVisitaCard({
        dni,
        nombres: '',
        apellido_paterno: '',
        apellido_materno: '',
        codigo_casa: null,
        propietario: null,
        esRegistroManual: true
      });
      return;
    }

    // 2. Si es de 8 dígitos y no está en Supabase, consultar API RENIEC (Decolecta)
    if (btnText) btnText.innerText = "Consultando RENIEC...";
    let dataApi = null;

    // Intento A: Servidor local (/api/dni)
    try {
      const resLocal = await fetch(`/api/dni?numero=${dni}`);
      if (resLocal.ok) {
        dataApi = await resLocal.json();
      }
    } catch (_) { }

    // Intento B: Función RPC en Supabase (para cuando está publicado en GitHub Pages)
    if (!dataApi || !dataApi.first_name) {
      const { data: rpcData, error: rpcErr } = await supabaseClient
        .rpc('consultar_dni_decolecta', { p_dni: dni });
      if (!rpcErr && rpcData && rpcData.first_name) {
        dataApi = rpcData;
      }
    }

    if (!dataApi || !dataApi.first_name) {
      renderVisitaCard({
        dni,
        nombres: '',
        apellido_paterno: '',
        apellido_materno: '',
        codigo_casa: null,
        propietario: null,
        esRegistroManual: true
      });
      return;
    }

    renderVisitaCard({
      dni: dataApi.document_number || dni,
      nombres: (dataApi.first_name || '').toUpperCase().trim(),
      apellido_paterno: (dataApi.first_last_name || '').toUpperCase().trim(),
      apellido_materno: (dataApi.second_last_name || '').toUpperCase().trim(),
      codigo_casa: null,
      propietario: null
    });

  } catch (e) {
    console.error("Error validando visita:", e);
  } finally {
    if (btnValidar) btnValidar.disabled = false;
    if (btnText) btnText.innerText = "Validar";
  }
}

function renderVisitaCard(datosVisita) {
  const esManual = Boolean(datosVisita.esRegistroManual);
  playAudioFeedback(!esManual);
  currentVisitaData = datosVisita;
  currentVisitaPropietario = null;

  const container = document.getElementById("resultadoContainer");
  container.classList.remove("hidden");

  const nombreOrdenado = `${datosVisita.apellido_paterno || ''} ${datosVisita.apellido_materno || ''} ${datosVisita.nombres || ''}`.replace(/\s+/g, ' ').trim();

  const headerHtml = esManual
    ? `
      <div class="border-b border-slate-100 pb-3 space-y-2.5">
        <div class="text-center">
          <span class="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase mb-1 border bg-amber-100 text-amber-800 border-amber-300">
            📝 Registro Manual — DNI ${datosVisita.dni}
          </span>
          <p class="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 font-semibold">
            No encontrado en RENIEC. Ingresa los datos del DNI físico (quedará guardado para próximas visitas).
          </p>
        </div>
        <div class="space-y-2">
          <input type="text" id="inputVisitaNombres" autocomplete="off"
            placeholder="Nombres (obligatorio)"
            class="w-full bg-white border-2 border-slate-400 focus:border-purple-600 rounded-xl px-3 py-2 text-sm text-slate-900 font-bold uppercase placeholder-slate-400 focus:outline-none shadow-sm">
          <div class="grid grid-cols-2 gap-2">
            <input type="text" id="inputVisitaPaterno" autocomplete="off"
              placeholder="Ap. Paterno *"
              class="w-full bg-white border-2 border-slate-400 focus:border-purple-600 rounded-xl px-3 py-2 text-sm text-slate-900 font-bold uppercase placeholder-slate-400 focus:outline-none shadow-sm">
            <input type="text" id="inputVisitaMaterno" autocomplete="off"
              placeholder="Ap. Materno"
              class="w-full bg-white border-2 border-slate-400 focus:border-purple-600 rounded-xl px-3 py-2 text-sm text-slate-900 font-bold uppercase placeholder-slate-400 focus:outline-none shadow-sm">
          </div>
        </div>
      </div>
    `
    : `
      <div class="text-center border-b border-slate-100 pb-3">
        <span class="text-slate-900 font-black text-lg leading-tight block">${nombreOrdenado}</span>
      </div>
    `;

  container.innerHTML = `
    <div class="bg-white border-2 border-purple-500 rounded-2xl p-5 space-y-4 shadow-md animate-pop">
      ${headerHtml}

      <div class="space-y-2">
        <h3 class="text-center font-bold text-[13px] text-slate-800">¿A qué residente o propietario visita hoy?</h3>

        <!-- Caja cuando ya hay residente/propietario seleccionado -->
        <div id="visitaPropietarioSeleccionadoBox" class="hidden bg-emerald-50 border-2 border-emerald-500 rounded-xl p-3 flex items-center justify-between gap-2">
          <div class="min-w-0">
            <span class="text-[10px] font-black uppercase text-emerald-700 block">Visita dirigida a</span>
            <strong id="visitaNombrePropietarioElegido" class="text-sm font-black text-emerald-950 block leading-snug break-words">—</strong>
          </div>
          <button type="button" onclick="cambiarPropietarioVisita()"
            class="text-[11px] font-extrabold text-emerald-800 bg-white border border-emerald-300 px-2.5 py-1 rounded-lg hover:bg-emerald-100 shrink-0">
            Cambiar
          </button>
        </div>

        <!-- Selector de dirección cuando el residente tiene 2 o más casas -->
        <div id="visitaSelectorCasaMultipleBox" class="hidden"></div>

        <!-- Buscador con Lupa por nombre del propietario, cónyuge o residente -->
        <div id="visitaBuscadorPropietarioWrapper" class="space-y-1.5">
          <div class="relative">
            <input type="text" id="inputBuscarPropietarioVisita" oninput="filtrarPropietariosVisita()" autocomplete="off"
              placeholder="Buscar propietario, cónyuge o familiar..."
              class="w-full bg-white border-2 border-slate-400 focus:border-purple-600 rounded-xl pl-10 pr-9 py-2.5 text-sm text-slate-900 font-bold placeholder-slate-400 focus:outline-none shadow-sm">
            <svg class="w-4 h-4 text-slate-500 absolute left-3.5 top-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path>
            </svg>
            <button type="button" id="btnLimpiarLupaVisita" onclick="limpiarLupaPropietarioVisita()"
              class="hidden absolute right-2.5 top-2.5 p-1 text-slate-400 hover:text-slate-700">
              ✕
            </button>
          </div>
          <div id="listaResultadosPropietariosVisita" class="max-h-48 overflow-y-auto bg-white border border-slate-300 rounded-xl divide-y divide-slate-100 shadow-inner hidden"></div>
        </div>
      </div>

      <!-- Agregar Placa -->
      <div class="space-y-2">
        <div class="flex justify-end">
          <button type="button" onclick="togglePlacaVisita()"
            class="w-1/2 bg-white border-2 border-purple-600 text-purple-900 font-extrabold py-2 px-2 rounded-lg text-[10px] flex items-center justify-center gap-1.5 shadow-sm active:bg-purple-50 active:scale-95 transition-all uppercase tracking-wide">
            <img src="iconos/carro.svg" class="w-4 h-4" alt="Auto">
            AGREGAR PLACA
          </button>
        </div>
        <div id="contenedorPlacaVisita" class="hidden transition-all">
          <input type="text" id="placaInputVisita" placeholder="PLACA (ABC123)"
            class="w-full bg-white border-2 border-purple-600 rounded-lg px-3 py-2.5 text-center text-sm font-black text-slate-900 placeholder-slate-400 focus:bg-purple-50 focus:outline-none uppercase tracking-widest shadow-inner">
        </div>
      </div>

      <button type="button" id="btnIngresoVisita" onclick="confirmarIngresoVisita(this)"
        class="w-full bg-purple-600 hover:bg-purple-700 active:scale-[0.98] text-white font-extrabold py-3 rounded-xl shadow-md shadow-purple-600/20 text-xs transition-all tracking-wide uppercase disabled:opacity-60">
        REGISTRAR INGRESO
      </button>
    </div>
  `;

  if (datosVisita.codigo_casa && datosVisita.propietario) {
    seleccionarPropietarioVisita(datosVisita.codigo_casa, datosVisita.propietario);
  } else {
    cambiarPropietarioVisita();
  }

  if (esManual) {
    const inputNombres = document.getElementById("inputVisitaNombres");
    if (inputNombres) inputNombres.focus();
  }
}

function obtenerConfigLupa(contexto) {
  if (contexto === 'celeste' || contexto === 'verde') {
    const esVerde = (contexto === 'verde');
    const sufijo = esVerde ? 'Verde' : 'Celeste';
    return {
      contexto,
      accentText: esVerde ? 'text-emerald-700' : 'text-sky-700',
      accentBgSoft: esVerde ? 'bg-emerald-50' : 'bg-sky-50',
      accentHoverBg: esVerde ? 'hover:bg-emerald-50' : 'hover:bg-sky-50',
      accentActiveBg: esVerde ? 'active:bg-emerald-100' : 'active:bg-sky-100',
      accentBorder: esVerde ? 'border-emerald-200' : 'border-sky-200',
      accentBorderStrong: esVerde ? 'border-emerald-300' : 'border-sky-300',
      multiHoverBg: esVerde ? 'hover:bg-emerald-100' : 'hover:bg-sky-100',
      inputId: `inputBuscarPropietario${sufijo}`,
      listaId: `listaResultadosPropietarios${sufijo}`,
      btnLimpiarId: `btnLimpiarLupa${sufijo}`,
      wrapperId: `${contexto}BuscadorPropietarioWrapper`,
      multiBoxId: `${contexto}SelectorCasaMultipleBox`,
      selectedBoxId: `${contexto}PropietarioSeleccionadoBox`,
      selectedNameId: `${contexto}NombrePropietarioElegido`
    };
  }
  return {
    contexto: 'visita',
    accentText: 'text-purple-700',
    accentBgSoft: 'bg-purple-50',
    accentHoverBg: 'hover:bg-purple-50',
    accentActiveBg: 'active:bg-purple-100',
    accentBorder: 'border-purple-200',
    accentBorderStrong: 'border-purple-300',
    multiHoverBg: 'hover:bg-purple-100',
    inputId: 'inputBuscarPropietarioVisita',
    listaId: 'listaResultadosPropietariosVisita',
    btnLimpiarId: 'btnLimpiarLupaVisita',
    wrapperId: 'visitaBuscadorPropietarioWrapper',
    multiBoxId: 'visitaSelectorCasaMultipleBox',
    selectedBoxId: 'visitaPropietarioSeleccionadoBox',
    selectedNameId: 'visitaNombrePropietarioElegido'
  };
}

function filtrarPropietariosVisita() {
  filtrarPropietariosLupa('visita');
}

function filtrarPropietariosLupa(contexto = 'visita') {
  const cfg = obtenerConfigLupa(contexto);
  const input = document.getElementById(cfg.inputId);
  const listaEl = document.getElementById(cfg.listaId);
  const btnLimpiar = document.getElementById(cfg.btnLimpiarId);
  if (!input || !listaEl) return;

  const q = input.value.toLowerCase().trim();
  if (q === "") {
    if (btnLimpiar) btnLimpiar.classList.add("hidden");
    listaEl.classList.add("hidden");
    return;
  }

  if (btnLimpiar) btnLimpiar.classList.remove("hidden");
  listaEl.classList.remove("hidden");

  const coincidencias = listaDirectorioPropietarios
    .filter(item => item.Propietario.toLowerCase().includes(q))
    .slice(0, 15);

  if (coincidencias.length === 0) {
    listaEl.innerHTML = `<div class="p-3 text-xs text-slate-400 text-center font-semibold">No se encontró residente con "${input.value}"</div>`;
    return;
  }

  listaEl.innerHTML = coincidencias.map(item => {
    const esTitular = item.Parentesco === 'PROPIETARIO';
    const variasCasas = item.Casas.length > 1;
    const badgeVarias = variasCasas
      ? ` <span class="text-[10px] font-black ${cfg.accentText} ${cfg.accentBgSoft} border ${cfg.accentBorder} px-1.5 py-0.5 rounded ml-1">${item.Casas.length} casas</span>`
      : '';
    const subtitulo = esTitular
      ? `<span class="text-[10px] font-bold text-blue-700">PROPIETARIO</span>${badgeVarias}`
      : `<span class="text-[10px] font-bold ${cfg.accentText}">${item.Parentesco || 'RESIDENTE'}</span>${item.Titular ? `<span class="text-[10px] text-slate-500 font-medium"> • Titular: ${item.Titular}</span>` : ''}${badgeVarias}`;

    return `
      <button type="button"
        onclick="seleccionarResidenteGrupo(${item.idGrupo}, '${cfg.contexto}')"
        class="w-full text-left px-3.5 py-2.5 ${cfg.accentHoverBg} ${cfg.accentActiveBg} transition-colors flex items-center justify-between gap-2">
        <div class="min-w-0">
          <span class="font-extrabold text-xs text-slate-900 block leading-snug break-words">${item.Propietario}</span>
          <span class="block leading-snug break-words mt-0.5">${subtitulo}</span>
        </div>
        <span class="text-[10px] font-bold ${cfg.accentText} ${cfg.accentBgSoft} border ${cfg.accentBorder} px-2 py-0.5 rounded shrink-0">Elegir</span>
      </button>
    `;
  }).join('');
}

function seleccionarResidenteGrupo(idGrupo, contexto = 'visita') {
  const cfg = obtenerConfigLupa(contexto);
  const grupo = listaDirectorioPropietarios[idGrupo];
  if (!grupo || !grupo.Casas || grupo.Casas.length === 0) return;

  // Si solo tiene 1 casa, se selecciona directo en un solo toque
  if (grupo.Casas.length === 1) {
    seleccionarPropietarioLupa(cfg.contexto, grupo.Casas[0].Codigo, grupo.Propietario, grupo.Casas[0].UbicacionTexto);
    return;
  }

  // Si tiene 2 o más casas, mostramos sus direcciones limpias para que elija a cuál va
  const wrapEl = document.getElementById(cfg.wrapperId);
  const multiBox = document.getElementById(cfg.multiBoxId);
  if (wrapEl) wrapEl.classList.add("hidden");
  if (!multiBox) return;

  const propEsc = grupo.Propietario.replace(/'/g, "\\'");
  const botonesCasas = grupo.Casas.map(casa => {
    const codEsc = casa.Codigo.replace(/'/g, "\\'");
    const ubicEsc = casa.UbicacionTexto.replace(/'/g, "\\'");
    return `
      <button type="button"
        onclick="seleccionarPropietarioLupa('${cfg.contexto}', '${codEsc}', '${propEsc}', '${ubicEsc}')"
        class="w-full text-left bg-white ${cfg.multiHoverBg} active:scale-[0.99] border-2 ${cfg.accentBorderStrong} rounded-xl px-3.5 py-2.5 text-xs font-extrabold text-slate-900 flex items-center justify-between gap-2.5 shadow-sm transition-all">
        <span class="leading-snug break-words">📍 ${casa.UbicacionTexto}</span>
        <span class="text-[10px] font-black ${cfg.accentText} shrink-0">Elegir →</span>
      </button>
    `;
  }).join('');

  multiBox.innerHTML = `
    <div class="${cfg.accentBgSoft} border-2 ${cfg.accentBorderStrong} rounded-xl p-3 space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <div class="min-w-0">
          <span class="text-[10px] font-black uppercase ${cfg.accentText} block">Tiene ${grupo.Casas.length} propiedades</span>
          <strong class="text-sm font-black text-slate-900 block leading-snug break-words">${grupo.Propietario}</strong>
        </div>
        <button type="button" onclick="cambiarPropietarioLupa('${cfg.contexto}')"
          class="text-[11px] font-extrabold text-slate-600 bg-white border border-slate-300 px-2.5 py-1 rounded-lg hover:bg-slate-100 shrink-0">
          Volver
        </button>
      </div>
      <p class="text-[11px] font-bold text-slate-700">¿A cuál dirección se dirige hoy?</p>
      <div class="space-y-1.5">
        ${botonesCasas}
      </div>
    </div>
  `;
  multiBox.classList.remove("hidden");
}

function seleccionarPropietarioVisita(codigo, nombrePropietario, ubicacionTexto = '') {
  seleccionarPropietarioLupa('visita', codigo, nombrePropietario, ubicacionTexto);
}

function seleccionarPropietarioLupa(contexto, codigo, nombrePropietario, ubicacionTexto = '') {
  const cfg = obtenerConfigLupa(contexto);

  if (cfg.contexto === 'celeste' || cfg.contexto === 'verde') {
    const idxComodin = (currentValidatedWorkers || []).findIndex(w => w.es_comodin);
    if (idxComodin !== -1) {
      currentValidatedWorkers[idxComodin].codigo_casa = codigo;
      currentValidatedWorkers[idxComodin].propietario = nombrePropietario;
      const defaultHeader = document.getElementById(`${cfg.contexto}DefaultHeader_${idxComodin}`);
      if (defaultHeader) defaultHeader.classList.add("hidden");
    }
  } else {
    currentVisitaPropietario = { Codigo: codigo, Propietario: nombrePropietario };
  }

  const nombreEl = document.getElementById(cfg.selectedNameId);
  const boxEl = document.getElementById(cfg.selectedBoxId);
  const wrapEl = document.getElementById(cfg.wrapperId);
  const multiBox = document.getElementById(cfg.multiBoxId);
  if (nombreEl) {
    nombreEl.textContent = nombrePropietario;
  }
  if (multiBox) multiBox.classList.add("hidden");
  if (boxEl) boxEl.classList.remove("hidden");
  if (wrapEl) wrapEl.classList.add("hidden");
}

function cambiarPropietarioVisita() {
  cambiarPropietarioLupa('visita');
}

function cambiarPropietarioLupa(contexto = 'visita') {
  const cfg = obtenerConfigLupa(contexto);

  if (cfg.contexto === 'celeste' || cfg.contexto === 'verde') {
    const idxComodin = (currentValidatedWorkers || []).findIndex(w => w.es_comodin);
    if (idxComodin !== -1) {
      currentValidatedWorkers[idxComodin].codigo_casa = null;
      currentValidatedWorkers[idxComodin].propietario = "Sin casa asignada";
      const defaultHeader = document.getElementById(`${cfg.contexto}DefaultHeader_${idxComodin}`);
      if (defaultHeader) defaultHeader.classList.remove("hidden");
    }
  } else {
    currentVisitaPropietario = null;
  }

  const boxEl = document.getElementById(cfg.selectedBoxId);
  const wrapEl = document.getElementById(cfg.wrapperId);
  const multiBox = document.getElementById(cfg.multiBoxId);
  const input = document.getElementById(cfg.inputId);
  const listaEl = document.getElementById(cfg.listaId);
  const btnLimpiar = document.getElementById(cfg.btnLimpiarId);
  if (boxEl) boxEl.classList.add("hidden");
  if (multiBox) {
    multiBox.classList.add("hidden");
    multiBox.innerHTML = "";
  }
  if (wrapEl) wrapEl.classList.remove("hidden");
  if (input) input.value = "";
  if (listaEl) listaEl.classList.add("hidden");
  if (btnLimpiar) btnLimpiar.classList.add("hidden");
}

function limpiarLupaPropietarioVisita() {
  limpiarLupaPropietario('visita');
}

function limpiarLupaPropietario(contexto = 'visita') {
  const cfg = obtenerConfigLupa(contexto);
  const input = document.getElementById(cfg.inputId);
  if (input) {
    input.value = "";
    filtrarPropietariosLupa(cfg.contexto);
    input.focus();
  }
}

function togglePlacaVisita() {
  const cont = document.getElementById("contenedorPlacaVisita");
  const inp = document.getElementById("placaInputVisita");
  if (cont) {
    cont.classList.toggle("hidden");
    if (!cont.classList.contains("hidden") && inp) inp.focus();
  }
}

async function confirmarIngresoVisita(btnElement) {
  if (isRegistering || !currentVisitaData || !supabaseClient) return;

  if (currentVisitaData.esRegistroManual) {
    const inpNombres = document.getElementById("inputVisitaNombres");
    const inpPaterno = document.getElementById("inputVisitaPaterno");
    const inpMaterno = document.getElementById("inputVisitaMaterno");
    const nombresVal = (inpNombres?.value || '').replace(/\s+/g, ' ').trim().toUpperCase();
    const paternoVal = (inpPaterno?.value || '').replace(/\s+/g, ' ').trim().toUpperCase();
    const maternoVal = (inpMaterno?.value || '').replace(/\s+/g, ' ').trim().toUpperCase();

    if (!nombresVal) {
      alert("Por favor, ingresa los nombres del visitante.");
      if (inpNombres) inpNombres.focus();
      return;
    }
    if (!paternoVal) {
      alert("Por favor, ingresa el apellido paterno del visitante.");
      if (inpPaterno) inpPaterno.focus();
      return;
    }

    currentVisitaData.nombres = nombresVal;
    currentVisitaData.apellido_paterno = paternoVal;
    currentVisitaData.apellido_materno = maternoVal;
  }

  if (!currentVisitaPropietario) {
    alert("Por favor, busca y selecciona en la lupa al propietario que visita.");
    const inp = document.getElementById("inputBuscarPropietarioVisita");
    if (inp) inp.focus();
    return;
  }

  isRegistering = true;
  let originalBtnHtml = "";
  if (btnElement) {
    originalBtnHtml = btnElement.innerHTML;
    btnElement.disabled = true;
    btnElement.innerHTML = "REGISTRANDO...";
  }

  const container = document.getElementById("resultadoContainer");
  const dniLimpio = currentVisitaData.dni.trim();
  const nombresMayus = (currentVisitaData.nombres || '').toUpperCase().trim();
  const paternoMayus = (currentVisitaData.apellido_paterno || '').toUpperCase().trim();
  const maternoMayus = (currentVisitaData.apellido_materno || '').toUpperCase().trim();
  const nombreFormatoHistorial = `${paternoMayus} ${maternoMayus} ${nombresMayus}`.replace(/\s+/g, ' ').trim();

  const placaInput = document.getElementById("placaInputVisita");
  const contPlaca = document.getElementById("contenedorPlacaVisita");
  const placaValue = placaInput && contPlaca && !contPlaca.classList.contains("hidden") && placaInput.value.trim() !== ""
    ? placaInput.value.trim().toUpperCase()
    : null;

  try {
    // 1. Guardar o actualizar relación DNI -> Casa en public.padron_dni
    const { error: errVisitas } = await supabaseClient
      .from('padron_dni')
      .upsert([{
        dni: dniLimpio,
        nombres: nombresMayus,
        apellido_paterno: paternoMayus,
        apellido_materno: maternoMayus,
        codigo_casa: currentVisitaPropietario.Codigo
      }], { onConflict: 'dni' });

    if (errVisitas) throw errVisitas;

    // 2. Insertar el ingreso en public.historial_ingresos
    const { error: errHistorial } = await supabaseClient
      .from('historial_ingresos')
      .insert([{
        dni: dniLimpio,
        nombre_trabajador: nombreFormatoHistorial,
        codigo_casa: currentVisitaPropietario.Codigo,
        propietario: currentVisitaPropietario.Propietario,
        codigo_carnet: null,
        estado: 'PERMITIDO',
        observaciones: 'VISITA',
        placa: placaValue
      }]);

    if (errHistorial) throw errHistorial;

    container.innerHTML = `
      <div class="bg-purple-600 text-white rounded-2xl p-6 text-center space-y-3 shadow-xl animate-pop">
        <div class="w-20 h-20 bg-white text-purple-600 rounded-full flex items-center justify-center mx-auto shadow-md">
          <svg class="w-12 h-12 animate-bounce" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="4" d="M5 13l4 4L19 7"></path>
          </svg>
        </div>
        <h2 class="text-2xl font-black tracking-wider uppercase">¡REGISTRADO!</h2>
      </div>
    `;

    setTimeout(() => {
      document.getElementById("dniInput").value = "";
      container.classList.add("hidden");
      currentVisitaData = null;
      currentVisitaPropietario = null;
      document.getElementById("dniInput").focus();
      cargarTrabajadoresEnObra();
      isRegistering = false;
    }, 1400);

  } catch (err) {
    console.error("Error al registrar visita:", err);
    alert("Ocurrió un error al registrar la visita: " + err.message);
    isRegistering = false;
    if (btnElement) {
      btnElement.disabled = false;
      btnElement.innerHTML = originalBtnHtml;
    }
  }
}

function setFiltroEnObra(categoria) {
  currentCategoryFilter = categoria;

  // Actualizar estilos de las pastillas (pills)
  const pills = {
    'TODOS': document.getElementById("pillFiltroTodos"),
    'OBRAS': document.getElementById("pillFiltroObras"),
    'CELESTE': document.getElementById("pillFiltroCeleste"),
    'VERDE': document.getElementById("pillFiltroVerde"),
    'VISITA': document.getElementById("pillFiltroVisita"),
  };

  const activoCls = "py-2 px-1 rounded-lg transition-all text-center bg-white border border-slate-400 text-slate-950 shadow-md font-black";
  const inactivoCls = "py-2 px-1 rounded-lg transition-all text-center text-slate-900 hover:text-black font-extrabold";

  Object.keys(pills).forEach(cat => {
    if (pills[cat]) {
      pills[cat].className = (cat === categoria) ? activoCls : inactivoCls;
    }
  });

  filtrarTrabajadoresEnObra();
}

function actualizarContadoresCategoria(todos) {
  const cntTodos = document.getElementById("cntFiltroTodos");
  const cntObras = document.getElementById("cntFiltroObras");
  const cntCeleste = document.getElementById("cntFiltroCeleste");
  const cntVerde = document.getElementById("cntFiltroVerde");
  const cntVisita = document.getElementById("cntFiltroVisita");

  if (!cntTodos) return;

  const total = todos.length;
  let obras = 0;
  let celestes = 0;
  let verdes = 0;
  let visitas = 0;

  todos.forEach(w => {
    if (w.observaciones === 'CELESTE') celestes++;
    else if (w.observaciones === 'VERDE') verdes++;
    else if (w.observaciones === 'VISITA') visitas++;
    else obras++; // OBRAS o SCTR
  });

  cntTodos.innerText = total;
  cntObras.innerText = obras;
  cntCeleste.innerText = celestes;
  cntVerde.innerText = verdes;
  if (cntVisita) cntVisita.innerText = visitas;
}

// Cargar y Renderizar Trabajadores en Obra
async function cargarTrabajadoresEnObra() {
  if (!supabaseClient) return;

  const { data } = await supabaseClient
    .from('historial_ingresos')
    .select('id, dni, nombre_trabajador, codigo_casa, propietario, observaciones, codigo_carnet, created_at, placa')
    .is('fecha_salida', null)
    .eq('estado', 'PERMITIDO')
    .order('created_at', { ascending: false });

  window.cacheEnObra = data || [];
  actualizarContadoresCategoria(window.cacheEnObra);
  filtrarTrabajadoresEnObra();
}

function renderListaEnObra(items) {
  const container = document.getElementById("listaEnObra");
  const badgeNav = document.getElementById("navBadgeEnObra");
  const badgeCount = document.getElementById("badgeCountEnObra");

  if (!container || !badgeNav || !badgeCount) return;

  const totalEnObra = window.cacheEnObra ? window.cacheEnObra.length : items.length;
  badgeCount.innerText = `${totalEnObra} persona${totalEnObra === 1 ? '' : 's'}`;
  
  if (totalEnObra > 0) {
    badgeNav.innerText = totalEnObra;
    badgeNav.classList.remove("hidden");
    badgeNav.classList.add("flex");
  } else {
    badgeNav.classList.add("hidden");
    badgeNav.classList.remove("flex");
  }

  if (items.length === 0) {
    container.innerHTML = `
      <div class="text-center py-8 bg-white border border-slate-300 rounded-2xl p-4 text-slate-800 font-bold text-xs shadow-sm">
        ${window.cacheEnObra && window.cacheEnObra.length > 0 ? 'No hay resultados para este filtro o búsqueda.' : 'No hay personal dentro del condominio actualmente.'}
      </div>
    `;
    return;
  }

  container.innerHTML = items.map(w => {
    const hora = new Date(w.created_at).toLocaleTimeString('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit' });
    const esCeleste = w.observaciones === 'CELESTE';
    const esVerde = w.observaciones === 'VERDE';
    const esVisita = w.observaciones === 'VISITA';
    const propietarioNombre = w.propietario || `Casa ${w.codigo_casa}`;

    let textoVisualDestino = propietarioNombre;
    if (esCeleste && w.codigo_carnet) {
      textoVisualDestino = `💳 ${w.codigo_carnet} - ${propietarioNombre}`;
    } else if (esVerde && w.codigo_carnet) {
      textoVisualDestino = `🌿 ${w.codigo_carnet} - ${propietarioNombre}`;
    } else if (esVisita) {
      textoVisualDestino = `🚗 VISITA - ${propietarioNombre}`;
    }

    let badgeEstilo = 'bg-blue-100 text-blue-950 border-blue-300 font-bold';
    if (esCeleste) {
      badgeEstilo = 'bg-sky-100 text-sky-950 border-sky-300 font-extrabold';
    } else if (esVerde) {
      badgeEstilo = 'bg-emerald-100 text-emerald-950 border-emerald-300 font-extrabold';
    } else if (esVisita) {
      badgeEstilo = 'bg-purple-100 text-purple-950 border-purple-300 font-extrabold';
    }

    const badgePlaca = w.placa
      ? `<span class="bg-slate-800 text-white px-2 py-0.5 rounded text-[10px] font-black tracking-wider flex items-center gap-1"><img src="iconos/carro.svg" class="w-3.5 h-3.5 invert" alt="Auto"> ${w.placa}</span>`
      : '';

    return `
      <div class="card-en-obra bg-white border-2 border-slate-300 rounded-xl p-3.5 flex items-center justify-between gap-3 shadow-sm transition-all">
        <div class="space-y-1 min-w-0 flex-1">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="${badgeEstilo} border text-[10px] px-2 py-0.5 rounded truncate max-w-full">
              ${textoVisualDestino}
            </span>
            ${badgePlaca}
          </div>

          <h4 class="font-extrabold text-slate-950 text-sm truncate">${w.nombre_trabajador}</h4>

          <div class="flex items-center gap-2 text-xs text-slate-950 font-extrabold flex-wrap">
            <span>DNI: ${w.dni}</span>
            <span class="text-slate-400 font-bold">•</span>
            <span class="text-emerald-900 font-black">Ingresó ${hora}</span>
          </div>
        </div>

        <button 
          onclick="marcarSalida(${w.id || `'${w.dni}'`}, this)" 
          class="bg-red-600 hover:bg-red-700 active:scale-95 text-white px-3.5 py-2 rounded-xl text-xs font-black shrink-0 transition-all flex items-center gap-1 shadow-md shadow-red-600/20 tracking-wide uppercase"
        >
          <span>Salida</span>
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"></path>
          </svg>
        </button>
      </div>
    `;
  }).join('');
}

function filtrarTrabajadoresEnObra() {
  if (!window.cacheEnObra) return;

  const searchInput = document.getElementById("searchEnObra");
  const btnClear = document.getElementById("btnClearSearchEnObra");
  const q = searchInput ? searchInput.value.toLowerCase().trim() : "";

  // Mostrar u ocultar el botón 'X' para borrar búsqueda
  if (btnClear) {
    if (q !== "") {
      btnClear.classList.remove("hidden");
    } else {
      btnClear.classList.add("hidden");
    }
  }

  // Si el usuario escribe en el buscador, activamos automáticamente 'TODOS'
  // para que busque globalmente y ningún vigilante se confunda
  if (q !== "" && currentCategoryFilter !== 'TODOS') {
    currentCategoryFilter = 'TODOS';
    const pills = {
      'TODOS': document.getElementById("pillFiltroTodos"),
      'OBRAS': document.getElementById("pillFiltroObras"),
      'CELESTE': document.getElementById("pillFiltroCeleste"),
      'VERDE': document.getElementById("pillFiltroVerde"),
      'VISITA': document.getElementById("pillFiltroVisita"),
    };
    const activoCls = "py-2 px-1 rounded-lg transition-all text-center bg-white border border-slate-400 text-slate-950 shadow-md font-black";
    const inactivoCls = "py-2 px-1 rounded-lg transition-all text-center text-slate-900 hover:text-black font-extrabold";

    Object.keys(pills).forEach(cat => {
      if (pills[cat]) {
        pills[cat].className = (cat === 'TODOS') ? activoCls : inactivoCls;
      }
    });
  }

  let filtrados = window.cacheEnObra;

  // 1. Si NO está buscando por texto, respeta la pastilla seleccionada
  if (q === "") {
    if (currentCategoryFilter === 'CELESTE') {
      filtrados = filtrados.filter(w => w.observaciones === 'CELESTE');
    } else if (currentCategoryFilter === 'VERDE') {
      filtrados = filtrados.filter(w => w.observaciones === 'VERDE');
    } else if (currentCategoryFilter === 'VISITA') {
      filtrados = filtrados.filter(w => w.observaciones === 'VISITA');
    } else if (currentCategoryFilter === 'OBRAS') {
      filtrados = filtrados.filter(w => w.observaciones !== 'CELESTE' && w.observaciones !== 'VERDE' && w.observaciones !== 'VISITA');
    }
  } else {
    // 2. Si SÍ está buscando texto, busca en el 100% de los trabajadores registrados
    filtrados = filtrados.filter(w =>
      (w.nombre_trabajador && w.nombre_trabajador.toLowerCase().includes(q)) ||
      (w.dni && w.dni.includes(q)) ||
      (w.propietario && w.propietario.toLowerCase().includes(q)) ||
      (w.codigo_carnet && w.codigo_carnet.toLowerCase().includes(q)) ||
      (w.placa && w.placa.toLowerCase().includes(q))
    );
  }

  renderListaEnObra(filtrados);
}

function limpiarBuscadorEnObra() {
  const searchInput = document.getElementById("searchEnObra");
  const btnClear = document.getElementById("btnClearSearchEnObra");
  if (searchInput) {
    searchInput.value = "";
  }
  if (btnClear) {
    btnClear.classList.add("hidden");
  }
  filtrarTrabajadoresEnObra();
  if (searchInput) {
    searchInput.focus();
  }
}

async function marcarSalida(idOrDni, btnElement) {
  if (!supabaseClient) return;
  const horaPeru = new Date().toLocaleString("sv-SE", { timeZone: "America/Lima" });

  // Activar animación inmediata de deslizar hacia la izquierda
  const card = btnElement ? btnElement.closest('.card-en-obra') : null;
  if (card) {
    card.classList.add('animate-slide-out-left');
  }

  let promesaUpdate;
  if (typeof idOrDni === 'number') {
    promesaUpdate = supabaseClient
      .from('historial_ingresos')
      .update({ fecha_salida: horaPeru })
      .eq('id', idOrDni);
  } else {
    promesaUpdate = supabaseClient
      .from('historial_ingresos')
      .update({ fecha_salida: horaPeru })
      .eq('dni', idOrDni)
      .is('fecha_salida', null);
  }

  // Esperar en paralelo a que termine la animación (340ms) y la actualización en Supabase
  await Promise.all([
    promesaUpdate,
    new Promise(resolve => setTimeout(resolve, 340))
  ]);

  // Al dar salida, limpiamos automáticamente el buscador
  // para que vuelva a mostrar inmediatamente toda la lista de personas dentro
  const searchInput = document.getElementById("searchEnObra");
  const btnClear = document.getElementById("btnClearSearchEnObra");
  if (searchInput) {
    searchInput.value = "";
  }
  if (btnClear) {
    btnClear.classList.add("hidden");
  }

  await cargarTrabajadoresEnObra();
}

// Inicialización de Eventos y Startup
document.addEventListener("DOMContentLoaded", () => {
  const dniInput = document.getElementById("dniInput");

  if (dniInput) {
    dniInput.addEventListener("keypress", function (e) {
      if (e.key === "Enter") {
        this.blur();
        validarDNI();
      }
    });

    dniInput.addEventListener("input", function () {
      let raw = this.value.toUpperCase();
      if (currentSearchMode === 'celeste') {
        if (!raw.startsWith("C")) {
          raw = "C" + raw.replace(/[^0-9]/g, "");
        } else {
          raw = "C" + raw.substring(1).replace(/[^0-9]/g, "");
        }
        this.value = raw;
      } else if (currentSearchMode === 'verde') {
        if (!raw.startsWith("V")) {
          raw = "V" + raw.replace(/[^0-9]/g, "");
        } else {
          raw = "V" + raw.substring(1).replace(/[^0-9]/g, "");
        }
        this.value = raw;
      } else if (currentSearchMode === 'visita') {
        this.value = raw.replace(/[^0-9]/g, "").slice(0, 16);
      }
    });
  }

  initSupabase();
  cargarTrabajadoresEnObra();
  cargarDirectorioPropietarios();
});

// =========================================================================
// MÓDULO INQUILINOS EN GARITA (SOLO CONSULTA — VERANO 2027)
// =========================================================================
const TEMPORADA_INQ_GARITA = 'VERANO_2027';
let inquilinosGaritaCache = [];
let inquilinosGaritaMeta = null;
let inquilinosGaritaCargado = false;
let filtroInqGarita = 'TODOS';

function normalizarTextoInqGarita(texto) {
  return String(texto || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/N\u0303/g, '\u0000')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0000/g, 'Ñ')
    .trim();
}

function escHtmlGarita(valor) {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fechaHoyLimaGaritaISO() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Lima' });
}

function formatearFechaCortaGarita(iso) {
  if (!iso) return '—';
  const partes = String(iso).slice(0, 10).split('-');
  if (partes.length !== 3) return iso;
  return `${partes[2]}/${partes[1]}/${partes[0]}`;
}

function calcularEstadoInqGarita(rec, hoyISO) {
  const exp = String(rec.expediente_aprobado || '').trim().toUpperCase();
  const aut = String(rec.ingreso_autorizado || '').trim().toUpperCase();

  if (aut.includes('CANCEL') || exp.includes('CANCEL')) {
    return {
      key: 'CANCELADO',
      label: 'CANCELADO',
      boxCls: 'bg-red-50 border-red-300',
      badgeCls: 'bg-red-700 text-white'
    };
  }
  if (aut !== 'OK') {
    return {
      key: 'NO_AUTORIZADO',
      label: aut === 'NO' ? 'NO AUTORIZADO' : (aut || 'PENDIENTE'),
      boxCls: 'bg-rose-50 border-rose-200',
      badgeCls: 'bg-rose-600 text-white'
    };
  }

  const ing = rec.ingreso_programado ? String(rec.ingreso_programado).slice(0, 10) : '';
  const sal = rec.salida_programada ? String(rec.salida_programada).slice(0, 10) : '';

  if (sal && sal < hoyISO) {
    return {
      key: 'VENCIDO',
      label: 'VENCIDO',
      boxCls: 'bg-slate-50 border-slate-200',
      badgeCls: 'bg-slate-500 text-white'
    };
  }
  if (ing && ing > hoyISO) {
    return {
      key: 'PROXIMO',
      label: 'PRÓXIMO',
      boxCls: 'bg-amber-50 border-amber-200',
      badgeCls: 'bg-amber-500 text-white'
    };
  }
  return {
    key: 'AUTORIZADO_HOY',
    label: 'AUTORIZADO',
    boxCls: 'bg-emerald-50 border-emerald-300',
    badgeCls: 'bg-emerald-600 text-white'
  };
}

function actualizarMetaGaritaUI() {
  const badge = document.getElementById('garitaInqMetaBadge');
  if (!badge) return;
  if (!inquilinosGaritaMeta) {
    badge.textContent = 'Sin Excel cargado';
    return;
  }

  const partes = [];
  if (inquilinosGaritaMeta.fecha_excel) partes.push(inquilinosGaritaMeta.fecha_excel);
  if (inquilinosGaritaMeta.hora_excel) partes.push(inquilinosGaritaMeta.hora_excel);
  let txt = partes.length > 0 ? `Excel Lima: ${partes.join(' ')}` : 'Sin Excel cargado';

  if (inquilinosGaritaMeta.ultima_fuente === 'WHATSAPP' && inquilinosGaritaMeta.updated_at) {
    const dt = new Date(inquilinosGaritaMeta.updated_at);
    const aj = dt.toLocaleString('es-PE', {
      timeZone: 'America/Lima',
      day: '2-digit',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    });
    txt += ` · Ajuste: ${aj}`;
  }
  badge.textContent = txt;
}

async function cargarInquilinosGarita(forzar = false) {
  if (!supabaseClient) return;
  const cont = document.getElementById('listaInquilinosGarita');

  try {
    // Chequeo ultra-ligero de versión (1 fila) para ahorrar egress
    const { data: meta } = await supabaseClient
      .from('inquilinos_meta')
      .select('temporada, titulo, fecha_excel, hora_excel, ultima_fuente, updated_at')
      .eq('temporada', TEMPORADA_INQ_GARITA)
      .maybeSingle();

    const cambioVersion = !inquilinosGaritaCargado
      || !inquilinosGaritaMeta
      || (meta && meta.updated_at !== inquilinosGaritaMeta.updated_at);

    if (meta) inquilinosGaritaMeta = meta;
    actualizarMetaGaritaUI();

    if (!forzar && !cambioVersion) {
      actualizarContadoresInqGarita();
      filtrarInquilinosGarita();
      return;
    }

    if (cont) {
      cont.innerHTML = `<div class="bg-white border border-slate-200 rounded-2xl p-6 text-center text-xs font-bold text-slate-500">Cargando padrón actualizado...</div>`;
    }

    let acumulados = [];
    let desde = 0;
    const chunk = 1000;
    while (true) {
      const { data, error } = await supabaseClient
        .from('inquilinos_temporada')
        .select('id, numero_orden, codigo_casa, propietario_excel, nombre_completo, ingreso_programado, salida_programada, expediente_aprobado, ingreso_autorizado, observacion, es_nuevo, origen_ultimo_cambio')
        .eq('temporada', TEMPORADA_INQ_GARITA)
        .eq('activo', true)
        .order('codigo_casa', { ascending: true })
        .order('ingreso_programado', { ascending: true })
        .range(desde, desde + chunk - 1);

      if (error) {
        if (cont) cont.innerHTML = `<div class="bg-rose-50 border border-rose-200 rounded-2xl p-5 text-center text-xs font-bold text-rose-700">Error cargando inquilinos: ${escHtmlGarita(error.message)}</div>`;
        return;
      }
      if (!data || data.length === 0) break;
      acumulados = acumulados.concat(data);
      if (data.length < chunk) break;
      desde += chunk;
    }

    inquilinosGaritaCache = acumulados;
    inquilinosGaritaCargado = true;
    actualizarContadoresInqGarita();
    filtrarInquilinosGarita();
  } catch (e) {
    console.error('Error en cargarInquilinosGarita:', e);
  }
}

function esAutorizadoIngresoHoy(rec, hoyISO) {
  const est = calcularEstadoInqGarita(rec, hoyISO);
  const ing = rec.ingreso_programado ? String(rec.ingreso_programado).slice(0, 10) : '';
  return est.key === 'AUTORIZADO_HOY' && ing === hoyISO;
}

function actualizarContadoresInqGarita() {
  const hoyISO = fechaHoyLimaGaritaISO();
  let cTodos = 0, cAutHoy = 0;
  inquilinosGaritaCache.forEach(r => {
    cTodos++;
    if (esAutorizadoIngresoHoy(r, hoyISO)) cAutHoy++;
  });
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt('cntGarInqTodos', cTodos);
  setTxt('cntGarInqAutHoy', cAutHoy);
}

function setFiltroInquilinosGarita(filtro) {
  filtroInqGarita = filtro === 'AUTORIZADO_HOY' ? 'AUTORIZADO_HOY' : 'TODOS';
  const estilos = {
    TODOS: { act: 'bg-blue-600 text-white shadow font-black', inact: 'text-slate-900 font-extrabold' },
    AUTORIZADO_HOY: { act: 'bg-emerald-600 text-white shadow font-black', inact: 'text-emerald-900 font-extrabold' }
  };
  const mapBtn = {
    TODOS: 'pillGarInqTodos',
    AUTORIZADO_HOY: 'pillGarInqAutHoy'
  };
  Object.entries(mapBtn).forEach(([k, id]) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    const st = estilos[k];
    btn.className = `py-2 px-2 rounded-lg transition-all text-center ${k === filtroInqGarita ? st.act : st.inact}`;
  });
  filtrarInquilinosGarita();
}

function limpiarBuscadorInquilinosGarita() {
  const input = document.getElementById('searchInquilinosGarita');
  if (input) {
    input.value = '';
    input.focus();
  }
  filtrarInquilinosGarita();
}

function filtrarInquilinosGarita() {
  const input = document.getElementById('searchInquilinosGarita');
  const btnClear = document.getElementById('btnClearSearchInqGarita');
  const raw = input ? input.value : '';
  const q = normalizarTextoInqGarita(raw);
  if (btnClear) btnClear.classList.toggle('hidden', q === '');

  const hoyISO = fechaHoyLimaGaritaISO();
  const filtrados = inquilinosGaritaCache.filter(rec => {
    if (filtroInqGarita === 'AUTORIZADO_HOY' && !esAutorizadoIngresoHoy(rec, hoyISO)) return false;

    if (!q) return true;
    const propOficial = mapaTitularesPorCasa[(rec.codigo_casa || '').trim().toUpperCase()] || '';
    return (
      normalizarTextoInqGarita(rec.codigo_casa).includes(q) ||
      normalizarTextoInqGarita(rec.nombre_completo).includes(q) ||
      normalizarTextoInqGarita(propOficial).includes(q) ||
      normalizarTextoInqGarita(rec.propietario_excel).includes(q) ||
      normalizarTextoInqGarita(rec.numero_orden).includes(q) ||
      normalizarTextoInqGarita(rec.observacion).includes(q)
    );
  });

  renderInquilinosGarita(filtrados, q, hoyISO);
}

function renderInquilinosGarita(lista, q, hoyISO) {
  const cont = document.getElementById('listaInquilinosGarita');
  if (!cont) return;

  if (lista.length === 0) {
    const msg = q && filtroInqGarita !== 'TODOS'
      ? `No se encontró "${escHtmlGarita(q)}" en este filtro.<br><button type="button" onclick="setFiltroInquilinosGarita('TODOS')" class="mt-2 inline-block bg-blue-600 text-white font-bold text-xs px-3 py-1.5 rounded-lg">Buscar en Todos</button>`
      : 'No se encontraron inquilinos con ese criterio.';
    cont.innerHTML = `<div class="bg-white border-2 border-slate-200 rounded-2xl p-6 text-center text-xs font-bold text-slate-500">${msg}</div>`;
    return;
  }

  // Agrupar por codigo_casa para mostrar titular + todos sus inquilinos juntos
  const gruposMap = new Map();
  lista.forEach(rec => {
    const cod = (rec.codigo_casa || '').trim().toUpperCase();
    if (!gruposMap.has(cod)) {
      const prop = mapaTitularesPorCasa[cod] || rec.propietario_excel || 'Sin propietario';
      gruposMap.set(cod, { codigo: cod, propietario: prop, items: [] });
    }
    gruposMap.get(cod).items.push(rec);
  });

  const grupos = Array.from(gruposMap.values());

  const html = grupos.map(g => {
    const filasHtml = g.items.map(rec => {
      const est = calcularEstadoInqGarita(rec, hoyISO);
      const ingStr = formatearFechaCortaGarita(rec.ingreso_programado);
      const salStr = formatearFechaCortaGarita(rec.salida_programada);
      const obsHtml = rec.observacion
        ? `<div class="mt-2 text-[11px] font-medium text-slate-700 bg-white/80 border border-slate-200 rounded-lg px-2.5 py-1">${escHtmlGarita(rec.observacion)}</div>`
        : '';

      return `
        <div class="border ${est.boxCls} rounded-xl p-3">
          <div class="flex items-start justify-between gap-2">
            <div class="text-sm font-black text-slate-900 leading-tight min-w-0">${escHtmlGarita(rec.nombre_completo)}</div>
            <span class="shrink-0 text-[10px] font-black uppercase px-2 py-1 rounded-lg ${est.badgeCls} leading-none">
              ${escHtmlGarita(est.label)}
            </span>
          </div>
          <div class="mt-2 flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-slate-700">
            <span><span class="font-bold text-slate-500">Ingreso:</span> <span class="font-extrabold text-slate-900">${ingStr}</span></span>
            <span><span class="font-bold text-slate-500">Salida:</span> <span class="font-extrabold text-slate-900">${salStr}</span></span>
          </div>
          ${obsHtml}
        </div>
      `;
    }).join('');

    return `
      <div class="bg-white border-2 border-slate-200 rounded-2xl p-3.5 shadow-sm space-y-2.5">
        <div class="border-b border-slate-100 pb-2">
          <span class="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Propietario</span>
          <span class="block text-sm font-black text-slate-950 leading-tight mt-0.5">${escHtmlGarita(g.propietario)}</span>
        </div>
        <div class="space-y-2">
          ${filasHtml}
        </div>
      </div>
    `;
  }).join('');

  cont.innerHTML = html;
}
