// dashboard.js - Lógica del Panel Gerencial y Métricas
let mainChart = null;
let donutChart = null;
let currentMonthRecords = [];

const NOMBRES_MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

const ANIO_INICIO = 2026;
const MES_INICIO = 9; // Octubre (base 0)

document.addEventListener('DOMContentLoaded', async () => {
  inicializarSelectoresFecha();
  if (typeof initSupabase === 'function') {
    initSupabase();
  }
  // No cargamos nada al inicio: entramos directo al Lobby (0 Egress)
});

// Inicializar selectores de año y mes: solo desde Octubre del año de inicio en adelante
function inicializarSelectoresFecha() {
  const hoy = new Date();
  const selectYear = document.getElementById('selectYear');

  const anioActual = Math.max(ANIO_INICIO, hoy.getFullYear());
  selectYear.innerHTML = '';

  // Solo desde el año de inicio hacia adelante (sin años anteriores vacíos)
  for (let anio = ANIO_INICIO; anio <= anioActual + 2; anio++) {
    const opt = document.createElement('option');
    opt.value = anio;
    opt.textContent = anio;
    if (anio === anioActual) opt.selected = true;
    selectYear.appendChild(opt);
  }

  // forzarMesActual = true para que al entrar se posicione SIEMPRE en el mes en el que te encuentras
  actualizarOpcionesMeses(true);
}

function actualizarOpcionesMeses(forzarMesActual = false) {
  const anioSeleccionado = parseInt(document.getElementById('selectYear').value, 10);
  const selectMonth = document.getElementById('selectMonth');
  const valorPrevio = forzarMesActual ? null : selectMonth.value;

  selectMonth.innerHTML = '';

  const hoy = new Date();
  const mesDesde = (anioSeleccionado === ANIO_INICIO) ? MES_INICIO : 0;

  // Primero los meses correspondientes (Octubre, Noviembre, Diciembre...)
  for (let m = mesDesde; m < 12; m++) {
    const opt = document.createElement('option');
    opt.value = m;
    opt.textContent = NOMBRES_MESES[m];
    selectMonth.appendChild(opt);
  }

  // Opción general para ver todo el acumulado histórico al final
  const optAll = document.createElement('option');
  optAll.value = 'ALL';
  optAll.textContent = 'Histórico Completo';
  selectMonth.appendChild(optAll);

  // Seleccionar automáticamente el mes actual
  if (!forzarMesActual && valorPrevio !== null && valorPrevio !== undefined && valorPrevio !== '' && valorPrevio !== 'ALL') {
    selectMonth.value = valorPrevio;
  } else if (anioSeleccionado === hoy.getFullYear() && hoy.getMonth() >= mesDesde) {
    selectMonth.value = hoy.getMonth();
  } else {
    selectMonth.value = mesDesde;
  }
}

async function cambiarAnio() {
  actualizarOpcionesMeses();
  await cargarDashboard();
}

async function cambiarMes() {
  await cargarDashboard();
}

// Función auxiliar para paginar en Supabase y superar el límite de 1000 registros por consulta
async function obtenerRegistrosPaginados(filtroFecha) {
  let acumulados = [];
  let desde = 0;
  const chunk = 1000;
  let continuar = true;

  while (continuar) {
    let query = supabaseClient
      .from('historial_ingresos')
      .select('id, created_at, fecha_salida, dni, nombre_trabajador, codigo_casa, propietario, observaciones, estado, placa');

    if (filtroFecha && filtroFecha.inicio && filtroFecha.fin) {
      query = query
        .gte('created_at', filtroFecha.inicio)
        .lte('created_at', filtroFecha.fin);
    }

    const { data, error } = await query
      .order('created_at', { ascending: true })
      .range(desde, desde + chunk - 1);

    if (error) {
      console.error("Error al paginar registros:", error);
      break;
    }

    if (!data || data.length === 0) {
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

  return acumulados;
}

// Carga principal de datos y actualización de gráficos
async function cargarDashboard() {
  mostrarCargando(true);

  const valorMes = document.getElementById('selectMonth').value;
  const anio = parseInt(document.getElementById('selectYear').value);
  const esHistoricoCompleto = (valorMes === 'ALL');

  try {
    if (!supabaseClient) {
      console.warn("Cliente de Supabase no listo.");
      mostrarCargando(false);
      return;
    }

    // 1. Consultar quién está dentro ahora mismo (tiempo real)
    const { count: dentroCount } = await supabaseClient
      .from('historial_ingresos')
      .select('*', { count: 'exact', head: true })
      .is('fecha_salida', null);

    document.getElementById('kpiDentroAhora').textContent = (dentroCount || 0).toLocaleString();

    let registros = [];
    let totalDiasMes = 30;
    let categoriasEjeX = [];
    let conteoDiario = [];

    if (esHistoricoCompleto) {
      // MODO HISTÓRICO COMPLETO (Traer todos los registros mediante paginación sin límite de 1000)
      registros = await obtenerRegistrosPaginados(null);
      currentMonthRecords = registros;

      const chartSub = document.getElementById('chartSubheading');
      if (chartSub) chartSub.textContent = `Mostrando todo el historial acumulado (${registros.length.toLocaleString()} registros)`;

      // Agrupar por mes/año para el gráfico
      const mesesMap = {};
      registros.forEach(rec => {
        if (!rec.created_at) return;
        const f = rec.created_at.split('T')[0].split(' ')[0]; // YYYY-MM-DD
        const anioMes = f.substring(0, 7); // YYYY-MM
        mesesMap[anioMes] = (mesesMap[anioMes] || 0) + 1;
      });

      const mesesOrdenados = Object.keys(mesesMap).sort();
      categoriasEjeX = mesesOrdenados.map(am => {
        const [a, m] = am.split('-');
        return `${NOMBRES_MESES[parseInt(m, 10) - 1].substring(0, 3)} ${a.substring(2)}`;
      });
      conteoDiario = mesesOrdenados.map(am => mesesMap[am]);

      // KPIs
      document.getElementById('kpiTotalMes').textContent = registros.length.toLocaleString();
      const promedio = (registros.length / Math.max(1, mesesOrdenados.length)).toFixed(1);
      document.getElementById('kpiPromedioDia').textContent = promedio;

      let maxVal = 0;
      let mesPicoStr = '--';
      mesesOrdenados.forEach(am => {
        if (mesesMap[am] > maxVal) {
          maxVal = mesesMap[am];
          mesPicoStr = am;
        }
      });
      document.getElementById('kpiDiaPicoCantidad').textContent = maxVal.toLocaleString();
      document.getElementById('kpiDiaPicoFecha').textContent = mesPicoStr;

    } else {
      // MODO MES ESPECÍFICO
      const mes = parseInt(valorMes, 10);
      const ultimoDia = new Date(anio, mes + 1, 0);
      totalDiasMes = ultimoDia.getDate();

      const mStr = String(mes + 1).padStart(2, '0');
      const dStr = String(totalDiasMes).padStart(2, '0');

      // Cubrimos ambos formatos de timestamp (con espacio o con T)
      const filtro = {
        inicio: `${anio}-${mStr}-01 00:00:00`,
        fin: `${anio}-${mStr}-${dStr} 23:59:59`
      };

      registros = await obtenerRegistrosPaginados(filtro);
      currentMonthRecords = registros;

      const chartSub = document.getElementById('chartSubheading');
      if (chartSub) {
        chartSub.textContent = `Tendencia de personas ingresadas en ${NOMBRES_MESES[mes]} ${anio}`;
      }

      // Preparar días del 1 al 31
      conteoDiario = new Array(totalDiasMes).fill(0);
      categoriasEjeX = [];
      for (let d = 1; d <= totalDiasMes; d++) {
        categoriasEjeX.push(`${d}`);
      }

      registros.forEach(rec => {
        if (!rec.created_at) return;
        const fechaStr = rec.created_at.split('T')[0].split(' ')[0];
        const partes = fechaStr.split('-');
        if (partes.length === 3) {
          const diaIndex = parseInt(partes[2], 10) - 1;
          if (diaIndex >= 0 && diaIndex < totalDiasMes) {
            conteoDiario[diaIndex]++;
          }
        }
      });

      // KPIs del mes
      const totalMes = registros.length;
      document.getElementById('kpiTotalMes').textContent = totalMes.toLocaleString();

      const hoy = new Date();
      const esMesActual = (hoy.getMonth() === mes && hoy.getFullYear() === anio);
      const diasTranscurridos = esMesActual ? Math.max(1, hoy.getDate()) : totalDiasMes;
      const promedio = (totalMes / diasTranscurridos).toFixed(1);
      document.getElementById('kpiPromedioDia').textContent = promedio;

      let maxIngresos = 0;
      let diaPicoNum = 1;
      conteoDiario.forEach((cant, idx) => {
        if (cant > maxIngresos) {
          maxIngresos = cant;
          diaPicoNum = idx + 1;
        }
      });
      document.getElementById('kpiDiaPicoCantidad').textContent = maxIngresos.toLocaleString();
      document.getElementById('kpiDiaPicoFecha').textContent = maxIngresos > 0 ? `Día ${diaPicoNum}` : 'Sin datos';
    }

    // 3. Procesar conteo por propietarios/casas y tipo de personal
    const mapaCasasPropietarios = {};
    const conteoPorTipo = { 'OBRAS': 0, 'CELESTE': 0, 'VERDE': 0, 'VISITA': 0 };

    registros.forEach(rec => {
      // Agrupar por casa y asociar su propietario
      const casa = (rec.codigo_casa || '').trim().toUpperCase();
      const propietario = (rec.propietario || '').trim();

      if (casa) {
        if (!mapaCasasPropietarios[casa]) {
          mapaCasasPropietarios[casa] = {
            casa: casa,
            propietario: propietario || 'Sin Propietario',
            cantidad: 0
          };
        } else if (propietario && (mapaCasasPropietarios[casa].propietario === 'Sin Propietario' || !mapaCasasPropietarios[casa].propietario)) {
          mapaCasasPropietarios[casa].propietario = propietario;
        }
        mapaCasasPropietarios[casa].cantidad++;
      }

      // Conteo por tipo de personal (Obras, Celeste, Verde, Visita)
      const obs = (rec.observaciones || '').toUpperCase();
      if (obs.includes('CELESTE')) {
        conteoPorTipo['CELESTE']++;
      } else if (obs.includes('VERDE')) {
        conteoPorTipo['VERDE']++;
      } else if (obs.includes('VISITA')) {
        conteoPorTipo['VISITA']++;
      } else {
        conteoPorTipo['OBRAS']++;
      }
    });

    // 4. Renderizar Gráfico de Área Suave
    const labelX = esHistoricoCompleto ? 'Meses' : NOMBRES_MESES[parseInt(valorMes, 10)];
    renderizarAreaChart(categoriasEjeX, conteoDiario, labelX);

    // 5. Renderizar Top Casas / Propietarios
    renderizarTopCasas(mapaCasasPropietarios, registros.length);

    // 6. Renderizar Donut Chart (Solo 3 tipos)
    renderizarDonutChart(conteoPorTipo);

  } catch (e) {
    console.error("Excepción en dashboard:", e);
  } finally {
    mostrarCargando(false);
  }
}

// Renderizar el Smooth Area Chart con ApexCharts
function renderizarAreaChart(dias, datos, nombreMes) {
  const chartContainer = document.querySelector("#chartContainer");

  const options = {
    series: [{
      name: 'Personas Ingresadas',
      data: datos
    }],
    chart: {
      type: 'area',
      height: 340,
      fontFamily: 'Inter, sans-serif',
      toolbar: {
        show: true,
        tools: {
          download: true,
          selection: false,
          zoom: false,
          zoomin: false,
          zoomout: false,
          pan: false,
          reset: false
        }
      },
      animations: {
        enabled: true,
        easing: 'easeinout',
        speed: 700
      }
    },
    colors: ['#2563eb'], // Azul corporativo elegante
    stroke: {
      curve: 'smooth',
      width: 3
    },
    fill: {
      type: 'gradient',
      gradient: {
        shadeIntensity: 1,
        opacityFrom: 0.45,
        opacityTo: 0.05,
        stops: [0, 90, 100]
      }
    },
    dataLabels: {
      enabled: false
    },
    grid: {
      borderColor: '#f1f5f9',
      strokeDashArray: 4,
      yaxis: { lines: { show: true } },
      xaxis: { lines: { show: false } }
    },
    xaxis: {
      categories: dias,
      title: {
        text: `Días de ${nombreMes}`,
        style: { color: '#94a3b8', fontSize: '11px', fontWeight: 600 }
      },
      labels: {
        style: { colors: '#64748b', fontSize: '11px', fontWeight: 600 },
        hideOverlappingLabels: true
      },
      axisBorder: { show: false },
      axisTicks: { show: false }
    },
    yaxis: {
      title: {
        text: 'N° Ingresos',
        style: { color: '#94a3b8', fontSize: '11px', fontWeight: 600 }
      },
      labels: {
        style: { colors: '#64748b', fontSize: '11px', fontWeight: 600 },
        formatter: (val) => Math.round(val)
      },
      min: 0
    },
    tooltip: {
      theme: 'light',
      x: {
        formatter: (val) => `${nombreMes} ${val}`
      },
      y: {
        formatter: (val) => `${val} personas`
      }
    },
    markers: {
      size: 3,
      colors: ['#2563eb'],
      strokeColors: '#ffffff',
      strokeWidth: 2,
      hover: { size: 6 }
    }
  };

  if (mainChart) {
    mainChart.destroy();
  }

  mainChart = new ApexCharts(chartContainer, options);
  mainChart.render();
}

// Renderizar Top 5 Propietarios y Casas con mayor afluencia
function renderizarTopCasas(mapaCasas, totalIngresos) {
  const container = document.getElementById('topCasasContainer');
  if (!container) return;

  const ordenadas = Object.values(mapaCasas)
    .sort((a, b) => b.cantidad - a.cantidad)
    .slice(0, 5);

  if (ordenadas.length === 0) {
    container.innerHTML = `<div class="text-xs text-slate-400 py-6 text-center">No hay registros de ingresos en este período.</div>`;
    return;
  }

  let html = '';
  const maxVal = ordenadas[0].cantidad;

  ordenadas.forEach((item, idx) => {
    const porcentajeRelativo = Math.round((item.cantidad / maxVal) * 100);
    const porcentajeTotal = totalIngresos > 0 ? ((item.cantidad / totalIngresos) * 100).toFixed(1) : 0;
    
    html += `
      <div class="space-y-1.5 p-2 rounded-xl hover:bg-slate-50 transition-colors">
        <div class="flex items-center justify-between text-xs gap-3">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="w-6 h-6 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center text-[11px] font-black shrink-0 border border-blue-100">#${idx + 1}</span>
            <div class="min-w-0" title="${item.casa ? 'Casa: ' + item.casa : ''}">
              <span class="font-extrabold text-slate-900 block truncate leading-tight">${item.propietario || item.casa}</span>
            </div>
          </div>
          <div class="text-right shrink-0">
            <span class="text-slate-900 font-extrabold text-xs">${item.cantidad}</span>
            <span class="text-[10px] text-slate-400 font-medium block">${porcentajeTotal}% del total</span>
          </div>
        </div>
        <div class="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
          <div class="bg-blue-600 h-1.5 rounded-full transition-all duration-500" style="width: ${porcentajeRelativo}%"></div>
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
}

// Renderizar Donut Chart de tipos de personal (Solo los 3 tipos del sistema)
function renderizarDonutChart(conteoPorTipo) {
  const container = document.querySelector("#donutChartContainer");
  if (!container) return;

  const etiquetas = Object.keys(conteoPorTipo);
  const valores = Object.values(conteoPorTipo);
  const totalValores = valores.reduce((a, b) => a + b, 0);

  if (totalValores === 0) {
    container.innerHTML = `<div class="text-xs text-slate-400 py-8 text-center">Sin datos en el período seleccionado.</div>`;
    return;
  }

  const options = {
    series: valores,
    labels: etiquetas,
    chart: {
      type: 'donut',
      height: 250,
      fontFamily: 'Inter, sans-serif'
    },
    colors: ['#2563eb', '#0284c7', '#10b981', '#9333ea'], // Obras (Azul), Celestes (Cielo), Verdes (Esmeralda), Visitas (Morado)
    legend: {
      position: 'bottom',
      fontSize: '12px',
      fontWeight: 600,
      labels: { colors: '#64748b' }
    },
    dataLabels: {
      enabled: true,
      formatter: (val) => `${Math.round(val)}%`
    },
    plotOptions: {
      pie: {
        donut: {
          size: '65%',
          labels: {
            show: true,
            total: {
              show: true,
              label: 'Total',
              fontSize: '12px',
              fontWeight: 700,
              color: '#64748b',
              formatter: () => totalValores.toLocaleString()
            }
          }
        }
      }
    },
    tooltip: {
      y: {
        formatter: (val) => `${val} personas`
      }
    }
  };

  if (donutChart) {
    donutChart.destroy();
  }

  donutChart = new ApexCharts(container, options);
  donutChart.render();
}

// Exportar datos a archivo Excel (.xlsx) real con el formato exacto de tu Google Sheets
function exportarExcel() {
  if (!currentMonthRecords || currentMonthRecords.length === 0) {
    alert("No hay registros para exportar en este mes.");
    return;
  }

  const valorMes = document.getElementById('selectMonth').value;
  const anio = document.getElementById('selectYear').value;
  const nombreMes = valorMes === 'ALL' ? 'Historico_Completo' : NOMBRES_MESES[parseInt(valorMes, 10)];

  // Encabezados idénticos a tu Google Sheets
  const headers = [
    "NOMBRE",
    "PROPIETARIO",
    "DNI",
    "FECHA",
    "HORA INGRESO",
    "HORA SALIDA",
    "VEHICULO PLACA",
    "OBSERVACIONES"
  ];

  // Filas formateadas
  const filas = currentMonthRecords.map(r => {
    let fechaStr = "";
    let horaIngresoStr = "";
    if (r.created_at) {
      const partes = r.created_at.split(/[T ]/);
      if (partes[0]) {
        const fPartes = partes[0].split('-');
        if (fPartes.length === 3) {
          fechaStr = `${fPartes[2]}/${fPartes[1]}/${fPartes[0]}`; // DD/MM/YYYY
        } else {
          fechaStr = partes[0];
        }
      }
      if (partes[1]) {
        horaIngresoStr = partes[1].split('.')[0]; // HH:MM:SS
      }
    }

    let horaSalidaStr = "";
    if (r.fecha_salida) {
      const partesSalida = r.fecha_salida.split(/[T ]/);
      horaSalidaStr = (partesSalida[1] || partesSalida[0]).split('.')[0];
    }

    return [
      r.nombre_trabajador || '',
      r.propietario || '',
      r.dni || '',
      fechaStr,
      horaIngresoStr,
      horaSalidaStr,
      r.placa || '',
      r.observaciones || ''
    ];
  });

  // Si SheetJS está cargado, generar archivo .xlsx nativo de Excel
  if (typeof XLSX !== 'undefined') {
    const aoa = [headers, ...filas];
    const ws = XLSX.utils.aoa_to_sheet(aoa);

    // Autoajustar ancho de columnas para que no salgan textos cortados
    ws['!cols'] = headers.map((h, i) => {
      let maxLen = h.length;
      filas.forEach(row => {
        const val = row[i] ? String(row[i]) : '';
        if (val.length > maxLen) maxLen = val.length;
      });
      return { wch: Math.min(Math.max(maxLen + 3, 12), 45) };
    });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Control_Obras");

    XLSX.writeFile(wb, `control_obras_${nombreMes}_${anio}.xlsx`);
  } else {
    // Respaldo en CSV si no hubiera conexión al CDN
    let csvContent = "\uFEFF" + headers.join(";") + "\n";
    filas.forEach(f => {
      csvContent += f.map(v => `"${String(v).replace(/"/g, '""')}"`).join(";") + "\n";
    });
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `control_obras_${nombreMes}_${anio}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}

function mostrarCargando(estado) {
  const el = document.getElementById('loadingIndicator');
  if (el) {
    if (estado) el.classList.remove('hidden');
    else el.classList.add('hidden');
  }
}

// =========================================================================
// MÓDULO 2: DIRECTORIO DE CASAS Y RESIDENTES (CRUD ULTRA-LIGERO DE EGRESS)
// =========================================================================
let directorioDataCache = [];
let directorioFiltrado = [];
let categoriasResidentesCache = [
  { id: 1, nombre: 'PROPIETARIO', orden: 1 },
  { id: 2, nombre: 'CONYUGE', orden: 2 },
  { id: 3, nombre: 'HIJO', orden: 3 },
  { id: 4, nombre: 'FAMILIAR', orden: 4 },
  { id: 5, nombre: 'INQUILINO', orden: 5 }
];
let estadisticasCargadas = false;
let directorioCargado = false;
let paginaActualDirectorio = 1;
const ITEMS_POR_PAGINA_DIR = 25;
let codigoCasaActualModal = null;

function cambiarVistaDashboard(vista) {
  const vistaIni = document.getElementById('vistaInicio');
  const vistaEst = document.getElementById('vistaEstadisticas');
  const vistaDir = document.getElementById('vistaDirectorio');
  const vistaFoto = document.getElementById('vistaFotochecks');
  const vistaInq = document.getElementById('vistaInquilinos');

  const navBtns = {
    inicio: document.getElementById('navBtnInicio'),
    estadisticas: document.getElementById('navBtnEstadisticas'),
    directorio: document.getElementById('navBtnDirectorio'),
    celestes: document.getElementById('navBtnCelestes'),
    verdes: document.getElementById('navBtnVerdes'),
    inquilinos: document.getElementById('navBtnInquilinos')
  };

  const claseActiva = "flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-extrabold transition-all bg-blue-600 text-white shadow-sm shadow-blue-600/20 w-full text-left whitespace-nowrap";
  const claseInactiva = "flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all text-slate-600 hover:bg-slate-100 hover:text-slate-900 w-full text-left whitespace-nowrap";

  [vistaIni, vistaEst, vistaDir, vistaFoto, vistaInq].forEach(v => {
    if (v) v.classList.add('hidden');
  });
  Object.values(navBtns).forEach(btn => {
    if (btn) btn.className = claseInactiva;
  });

  if (vista === 'directorio') {
    if (vistaDir) vistaDir.classList.remove('hidden');
    if (navBtns.directorio) navBtns.directorio.className = claseActiva;

    if (!directorioCargado) {
      cargarDatosDirectorioYResidentes();
    }
  } else if (vista === 'estadisticas') {
    if (vistaEst) vistaEst.classList.remove('hidden');
    if (navBtns.estadisticas) navBtns.estadisticas.className = claseActiva;

    if (!estadisticasCargadas) {
      estadisticasCargadas = true;
      cargarDashboard();
    }
  } else if (vista === 'celestes' || vista === 'verdes') {
    if (vistaFoto) vistaFoto.classList.remove('hidden');
    if (navBtns[vista]) navBtns[vista].className = claseActiva;
    activarModuloFotochecks(vista);
  } else if (vista === 'inquilinos') {
    if (vistaInq) vistaInq.classList.remove('hidden');
    if (navBtns.inquilinos) navBtns.inquilinos.className = claseActiva;
    cargarDatosInquilinos(false);
  } else {
    // Lobby / Inicio (0 consultas)
    if (vistaIni) vistaIni.classList.remove('hidden');
    if (navBtns.inicio) navBtns.inicio.className = claseActiva;
  }
}

async function cargarDatosDirectorioYResidentes() {
  mostrarCargando(true);
  const tbody = document.getElementById('tbodyDirectorio');
  if (tbody) {
    tbody.innerHTML = `<tr><td colspan="5" class="py-8 text-center text-slate-400 font-bold">Cargando directorio y residentes desde Supabase...</td></tr>`;
  }

  try {
    // 1. Cargar catálogo de categorías (si existe la tabla en Supabase)
    const { data: catData, error: catErr } = await supabaseClient
      .from('categorias_residentes')
      .select('id, nombre, orden')
      .order('orden', { ascending: true })
      .order('id', { ascending: true });

    if (!catErr && catData && catData.length > 0) {
      categoriasResidentesCache = catData;
    }
    poblarSelectNuevoParentesco();

    // 2. Consulta ligera (~35 KB) que trae todas las casas y sus residentes anidados
    const { data, error } = await supabaseClient
      .from('directorio')
      .select('Codigo, Ubicacion, Zona, residentes ( id, codigo_casa, nombre_completo, parentesco, dni, celular, activo )')
      .order('Codigo', { ascending: true });

    if (error) {
      console.error("Error cargando directorio:", error);
      if (tbody) tbody.innerHTML = `<tr><td colspan="5" class="py-8 text-center text-red-500 font-bold">Error al cargar directorio: ${error.message}</td></tr>`;
      return;
    }

    directorioDataCache = (data || []).map(c => ({
      ...c,
      residentes: Array.isArray(c.residentes) ? c.residentes : []
    }));
    directorioCargado = true;

    poblarFiltroZonas();
    actualizarBadgeResumenDirectorio();
    filtrarTablaDirectorio(true);
  } catch (err) {
    console.error("Excepción al cargar directorio:", err);
  } finally {
    mostrarCargando(false);
  }
}

function poblarFiltroZonas() {
  const selectZona = document.getElementById('selectFiltroZona');
  if (!selectZona) return;
  const valorActual = selectZona.value || 'TODAS';

  const zonasSet = new Set();
  directorioDataCache.forEach(c => {
    if (c.Zona && c.Zona.trim()) {
      zonasSet.add(c.Zona.trim().toUpperCase());
    }
  });

  const zonasOrdenadas = Array.from(zonasSet).sort();
  selectZona.innerHTML = `<option value="TODAS">Todas las Zonas (${directorioDataCache.length})</option>`;
  zonasOrdenadas.forEach(z => {
    const opt = document.createElement('option');
    opt.value = z;
    opt.textContent = z;
    selectZona.appendChild(opt);
  });

  if (zonasSet.has(valorActual)) {
    selectZona.value = valorActual;
  }
}

function actualizarBadgeResumenDirectorio() {
  const badge = document.getElementById('badgeResumenDirectorio');
  if (!badge) return;
  let totalResidentes = 0;
  directorioDataCache.forEach(c => {
    totalResidentes += (c.residentes ? c.residentes.length : 0);
  });
  badge.textContent = `${directorioDataCache.length} predios • ${totalResidentes} residentes`;
}

function normalizarTextoBusqueda(texto) {
  return (texto || '')
    .toString()
    .toUpperCase()
    .normalize('NFD')
    .replace(/N\u0303/g, '\u0000')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0000/g, 'Ñ')
    .trim();
}

function filtrarTablaDirectorio(resetPage = false) {
  if (resetPage) paginaActualDirectorio = 1;

  const q = normalizarTextoBusqueda(document.getElementById('inputBuscarDirectorio')?.value);
  const zonaFiltro = document.getElementById('selectFiltroZona')?.value || 'TODAS';

  directorioFiltrado = directorioDataCache.filter(casa => {
    const zon = (casa.Zona || '').toUpperCase();

    if (zonaFiltro !== 'TODAS' && zon !== zonaFiltro) {
      return false;
    }

    if (!q) return true;

    const matchCasa =
      normalizarTextoBusqueda(casa.Codigo).includes(q) ||
      normalizarTextoBusqueda(casa.Ubicacion).includes(q) ||
      normalizarTextoBusqueda(zon).includes(q);
    if (matchCasa) return true;

    // Buscar también dentro de cualquier residente de esa casa (nombre o DNI)
    return (casa.residentes || []).some(r =>
      normalizarTextoBusqueda(r.nombre_completo).includes(q) ||
      normalizarTextoBusqueda(r.dni).includes(q)
    );
  });

  renderizarTablaDirectorio();
}

function cambiarPaginaDirectorio(delta) {
  const totalPaginas = Math.max(1, Math.ceil(directorioFiltrado.length / ITEMS_POR_PAGINA_DIR));
  const nueva = paginaActualDirectorio + delta;
  if (nueva >= 1 && nueva <= totalPaginas) {
    paginaActualDirectorio = nueva;
    renderizarTablaDirectorio();
  }
}

function obtenerColorCodigoCasa(codigo) {
  return 'bg-blue-50 text-blue-700 border-blue-200/80';
}

function obtenerBadgeParentesco(parentesco) {
  const p = (parentesco || 'PROPIETARIO').toUpperCase();
  if (p === 'PROPIETARIO') return `<span class="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-blue-600 text-white">PROPIETARIO</span>`;
  return `<span class="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200/80">${p}</span>`;
}

function ordenarResidentesPorJerarquia(lista) {
  const mapaOrden = {};
  categoriasResidentesCache.forEach((cat, idx) => {
    mapaOrden[(cat.nombre || '').toUpperCase()] = cat.orden || (idx + 1);
  });
  return [...lista].sort((a, b) => {
    const pa = mapaOrden[(a.parentesco || '').toUpperCase()] || 99;
    const pb = mapaOrden[(b.parentesco || '').toUpperCase()] || 99;
    return pa - pb;
  });
}

function poblarSelectNuevoParentesco() {
  const sel = document.getElementById('nuevoResParentesco');
  if (!sel) return;
  const valPrevio = sel.value;
  sel.innerHTML = categoriasResidentesCache.map(c =>
    `<option value="${c.nombre}">${c.nombre}</option>`
  ).join('');
  if (valPrevio && categoriasResidentesCache.some(c => c.nombre === valPrevio)) {
    sel.value = valPrevio;
  } else if (categoriasResidentesCache.some(c => c.nombre === 'HIJO')) {
    sel.value = 'HIJO';
  }
}

function renderizarTablaDirectorio() {
  const tbody = document.getElementById('tbodyDirectorio');
  const infoPag = document.getElementById('infoPaginacionDirectorio');
  const btnPrev = document.getElementById('btnPrevDir');
  const btnNext = document.getElementById('btnNextDir');
  if (!tbody) return;

  const total = directorioFiltrado.length;
  if (total === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="py-8 text-center text-slate-400 font-medium">No se encontraron casas ni residentes con ese criterio.</td></tr>`;
    if (infoPag) infoPag.textContent = 'Mostrando 0 de 0';
    if (btnPrev) btnPrev.disabled = true;
    if (btnNext) btnNext.disabled = true;
    return;
  }

  const totalPaginas = Math.max(1, Math.ceil(total / ITEMS_POR_PAGINA_DIR));
  if (paginaActualDirectorio > totalPaginas) paginaActualDirectorio = totalPaginas;

  const inicio = (paginaActualDirectorio - 1) * ITEMS_POR_PAGINA_DIR;
  const fin = Math.min(inicio + ITEMS_POR_PAGINA_DIR, total);
  const paginaItems = directorioFiltrado.slice(inicio, fin);

  if (infoPag) infoPag.textContent = `Mostrando ${inicio + 1}–${fin} de ${total} predios`;
  if (btnPrev) btnPrev.disabled = (paginaActualDirectorio <= 1);
  if (btnNext) btnNext.disabled = (paginaActualDirectorio >= totalPaginas);

  let html = '';
  paginaItems.forEach(casa => {
    const colorCod = obtenerColorCodigoCasa(casa.Codigo);
    const residentesOrd = ordenarResidentesPorJerarquia(casa.residentes || []);

    let residentesHtml = '';
    if (residentesOrd.length === 0) {
      residentesHtml = `<span class="text-slate-400 italic text-[11px]">Sin residentes</span>`;
    } else {
      residentesHtml = `<div class="space-y-1">`;
      residentesOrd.forEach(r => {
        const dniTag = r.dni ? `<span class="text-[10px] text-slate-400 font-medium ml-1">· ${r.dni}</span>` : '';
        residentesHtml += `
          <div class="flex items-center flex-wrap gap-1.5">
            ${obtenerBadgeParentesco(r.parentesco)}
            <span class="font-semibold text-slate-800">${r.nombre_completo}</span>
            ${dniTag}
          </div>
        `;
      });
      residentesHtml += `</div>`;
    }

    const codEscapado = (casa.Codigo || '').replace(/'/g, "\\'");

    html += `
      <tr class="hover:bg-blue-50/30 transition-colors">
        <td class="py-3 px-4 align-top">
          <span class="inline-block font-bold text-xs px-2.5 py-0.5 rounded-lg border ${colorCod}">
            ${casa.Codigo}
          </span>
        </td>
        <td class="py-3 px-4 align-top">
          ${residentesHtml}
        </td>
        <td class="py-3 px-4 align-top font-medium text-slate-600">
          ${casa.Ubicacion || '<span class="text-slate-300">—</span>'}
        </td>
        <td class="py-3 px-4 align-top">
          <span class="text-[10px] font-bold uppercase text-slate-500">
            ${casa.Zona || '—'}
          </span>
        </td>
        <td class="py-3 px-4 align-top text-right">
          <button onclick="abrirModalCasa('${codEscapado}')"
            class="text-blue-600 hover:text-blue-800 hover:bg-blue-50 font-bold text-xs px-2.5 py-1 rounded-lg transition-all">
            Editar
          </button>
        </td>
      </tr>
    `;
  });

  tbody.innerHTML = html;
}

// =========================================================================
// MODAL: GESTIONAR CASA Y SUS RESIDENTES
// =========================================================================
function abrirModalCasa(codigoCasa) {
  const casa = directorioDataCache.find(c => c.Codigo === codigoCasa);
  if (!casa) return;

  codigoCasaActualModal = codigoCasa;
  document.getElementById('modalCasaCodigoBadge').textContent = casa.Codigo;
  document.getElementById('modalInputUbicacion').value = casa.Ubicacion || '';
  document.getElementById('modalInputZona').value = casa.Zona || '';

  // Limpiar formulario de nuevo residente
  document.getElementById('nuevoResNombre').value = '';
  document.getElementById('nuevoResParentesco').value = 'HIJO';
  document.getElementById('nuevoResDni').value = '';
  document.getElementById('nuevoResCelular').value = '';

  renderizarListaResidentesModal(casa);
  document.getElementById('modalGestionarCasa').classList.remove('hidden');
}

function cerrarModalCasa() {
  document.getElementById('modalGestionarCasa').classList.add('hidden');
  codigoCasaActualModal = null;
}

function renderizarListaResidentesModal(casa) {
  const cont = document.getElementById('modalListaResidentes');
  if (!cont) return;

  const residentesOrd = ordenarResidentesPorJerarquia(casa.residentes || []);
  if (residentesOrd.length === 0) {
    cont.innerHTML = `<div class="p-4 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">Sin residentes asociados.</div>`;
    return;
  }

  let html = '';
  residentesOrd.forEach(r => {
    const pActual = (r.parentesco || 'PROPIETARIO').toUpperCase();
    const listaCat = categoriasResidentesCache.map(c => c.nombre);
    if (!listaCat.includes(pActual)) listaCat.push(pActual);
    const opcionesParentesco = listaCat.map(op =>
      `<option value="${op}" ${op === pActual ? 'selected' : ''}>${op}</option>`
    ).join('');

    const nombreSafe = (r.nombre_completo || '').replace(/"/g, '&quot;');
    const dniSafe = (r.dni || '').replace(/"/g, '&quot;');
    const celSafe = (r.celular || '').replace(/"/g, '&quot;');

    html += `
      <div class="bg-slate-50/70 border border-slate-200/80 rounded-xl p-3 space-y-2">
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div class="sm:col-span-2">
            <input type="text" id="editResNombre_${r.id}" value="${nombreSafe}" placeholder="Apellidos y Nombres"
              class="w-full bg-white border border-slate-200 focus:border-blue-600 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-900 outline-none">
          </div>
          <div>
            <select id="editResParentesco_${r.id}"
              class="w-full bg-white border border-slate-200 focus:border-blue-600 rounded-lg px-2 py-1.5 text-xs font-semibold text-blue-700 outline-none">
              ${opcionesParentesco}
            </select>
          </div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 flex-1">
            <input type="text" id="editResDni_${r.id}" value="${dniSafe}" placeholder="DNI"
              class="w-28 bg-white border border-slate-200 focus:border-blue-600 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-700 outline-none">
            <input type="text" id="editResCel_${r.id}" value="${celSafe}" placeholder="Celular"
              class="w-32 bg-white border border-slate-200 focus:border-blue-600 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-700 outline-none">
          </div>
          <div class="flex items-center gap-1.5">
            <button id="btnSaveRes_${r.id}" onclick="guardarEdicionResidente(${r.id})"
              class="bg-blue-600 hover:bg-blue-700 text-white font-semibold text-[11px] px-3 py-1 rounded-lg transition-all">
              Guardar
            </button>
            <button onclick="eliminarResidenteDeCasa(${r.id})"
              class="text-slate-400 hover:text-rose-600 hover:bg-rose-50 font-semibold text-[11px] px-2 py-1 rounded-lg transition-all" title="Eliminar">
              Eliminar
            </button>
          </div>
        </div>
      </div>
    `;
  });

  cont.innerHTML = html;
}

async function guardarCambiosPredio() {
  if (!codigoCasaActualModal) return;

  const nuevaUbicacion = document.getElementById('modalInputUbicacion').value.trim();
  const nuevaZona = document.getElementById('modalInputZona').value.trim().toUpperCase();
  const btn = document.getElementById('btnGuardarUbicacion');

  btn.disabled = true;
  btn.textContent = 'Guardando...';

  try {
    const { error } = await supabaseClient
      .from('directorio')
      .update({
        Ubicacion: nuevaUbicacion || null,
        Zona: nuevaZona || null
      })
      .eq('Codigo', codigoCasaActualModal);

    if (error) {
      alert("Error al guardar ubicación: " + error.message);
      return;
    }

    // Actualizar memoria local sin recargar toda la tabla de Supabase (0 Egress extra)
    const casa = directorioDataCache.find(c => c.Codigo === codigoCasaActualModal);
    if (casa) {
      casa.Ubicacion = nuevaUbicacion || null;
      casa.Zona = nuevaZona || null;
    }

    poblarFiltroZonas();
    filtrarTablaDirectorio(false);

    btn.textContent = '✓ Guardado';
    setTimeout(() => {
      btn.textContent = 'Guardar Ubicación';
    }, 1500);
  } finally {
    btn.disabled = false;
  }
}

async function guardarEdicionResidente(idResidente) {
  const nombre = document.getElementById(`editResNombre_${idResidente}`)?.value.trim();
  const parentesco = document.getElementById(`editResParentesco_${idResidente}`)?.value;
  const dni = document.getElementById(`editResDni_${idResidente}`)?.value.trim();
  const celular = document.getElementById(`editResCel_${idResidente}`)?.value.trim();
  const btn = document.getElementById(`btnSaveRes_${idResidente}`);

  if (!nombre) {
    alert("El nombre del residente no puede estar vacío.");
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = '...';
  }

  try {
    const { error } = await supabaseClient
      .from('residentes')
      .update({
        nombre_completo: nombre,
        parentesco: parentesco,
        dni: dni || null,
        celular: celular || null
      })
      .eq('id', idResidente);

    if (error) {
      alert("Error al actualizar residente: " + error.message);
      return;
    }

    // Actualizar también la columna legacy en directorio si es PROPIETARIO (para mantener compatibilidad mientras producción antigua siga viva)
    if (parentesco === 'PROPIETARIO' && codigoCasaActualModal) {
      await supabaseClient
        .from('directorio')
        .update({ Propietario: nombre })
        .eq('Codigo', codigoCasaActualModal);
    }

    // Actualizar estado local en memoria (0 Egress adicional)
    const casa = directorioDataCache.find(c => c.Codigo === codigoCasaActualModal);
    if (casa && casa.residentes) {
      const resObj = casa.residentes.find(r => r.id === idResidente);
      if (resObj) {
        resObj.nombre_completo = nombre;
        resObj.parentesco = parentesco;
        resObj.dni = dni || null;
        resObj.celular = celular || null;
      }
      renderizarListaResidentesModal(casa);
    }

    filtrarTablaDirectorio(false);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Guardar';
    }
  }
}

async function agregarResidenteACasa() {
  if (!codigoCasaActualModal) return;

  const nombre = document.getElementById('nuevoResNombre').value.trim();
  const parentesco = document.getElementById('nuevoResParentesco').value;
  const dni = document.getElementById('nuevoResDni').value.trim();
  const celular = document.getElementById('nuevoResCelular').value.trim();

  if (!nombre) {
    alert("Ingresa los apellidos y nombres de la persona.");
    document.getElementById('nuevoResNombre').focus();
    return;
  }

  const { data, error } = await supabaseClient
    .from('residentes')
    .insert([{
      codigo_casa: codigoCasaActualModal,
      nombre_completo: nombre,
      parentesco: parentesco,
      dni: dni || null,
      celular: celular || null,
      activo: true
    }])
    .select()
    .single();

  if (error) {
    alert("Error al agregar residente: " + error.message);
    return;
  }

  // Actualizar estado local en memoria
  const casa = directorioDataCache.find(c => c.Codigo === codigoCasaActualModal);
  if (casa) {
    if (!casa.residentes) casa.residentes = [];
    casa.residentes.push(data);
    renderizarListaResidentesModal(casa);
  }

  document.getElementById('nuevoResNombre').value = '';
  document.getElementById('nuevoResDni').value = '';
  document.getElementById('nuevoResCelular').value = '';

  actualizarBadgeResumenDirectorio();
  filtrarTablaDirectorio(false);
}

async function eliminarResidenteDeCasa(idResidente) {
  const casa = directorioDataCache.find(c => c.Codigo === codigoCasaActualModal);
  const resObj = casa?.residentes?.find(r => r.id === idResidente);
  const nombre = resObj ? resObj.nombre_completo : 'este residente';

  if (!confirm(`¿Seguro que deseas eliminar a "${nombre}" de la casa ${codigoCasaActualModal}?`)) {
    return;
  }

  const { error } = await supabaseClient
    .from('residentes')
    .delete()
    .eq('id', idResidente);

  if (error) {
    alert("Error al eliminar residente: " + error.message);
    return;
  }

  if (casa && casa.residentes) {
    casa.residentes = casa.residentes.filter(r => r.id !== idResidente);
    renderizarListaResidentesModal(casa);
  }

  actualizarBadgeResumenDirectorio();
  filtrarTablaDirectorio(false);
}

// =========================================================================
// MODAL: CREAR NUEVA CASA Y PROPIETARIO TITULAR
// =========================================================================
function abrirModalNuevaCasa() {
  document.getElementById('inputNuevaCasaCodigo').value = '';
  document.getElementById('inputNuevaCasaUbicacion').value = '';
  document.getElementById('inputNuevaCasaZona').value = 'TOTORITAS';
  document.getElementById('inputNuevaCasaPropietario').value = '';
  document.getElementById('modalNuevaCasa').classList.remove('hidden');
}

function cerrarModalNuevaCasa() {
  document.getElementById('modalNuevaCasa').classList.add('hidden');
}

async function crearNuevaCasaEnSupabase() {
  const codigo = document.getElementById('inputNuevaCasaCodigo').value.trim().toUpperCase();
  const ubicacion = document.getElementById('inputNuevaCasaUbicacion').value.trim();
  const zona = document.getElementById('inputNuevaCasaZona').value.trim().toUpperCase();
  const propietario = document.getElementById('inputNuevaCasaPropietario').value.trim();

  if (!codigo || !propietario) {
    alert("El código de casa y el nombre del propietario titular son obligatorios.");
    return;
  }

  // 1. Insertar predio en directorio (incluyendo Propietario para compatibilidad legacy)
  const { error: errDir } = await supabaseClient
    .from('directorio')
    .insert([{
      Codigo: codigo,
      Propietario: propietario,
      Ubicacion: ubicacion || null,
      Zona: zona || null
    }]);

  if (errDir) {
    alert("Error al crear el código de casa: " + errDir.message);
    return;
  }

  // 2. Insertar propietario titular en residentes
  const { data: nuevoRes, error: errRes } = await supabaseClient
    .from('residentes')
    .insert([{
      codigo_casa: codigo,
      nombre_completo: propietario,
      parentesco: 'PROPIETARIO',
      activo: true
    }])
    .select()
    .single();

  if (errRes) {
    alert("Se creó la casa, pero hubo un aviso al crear el residente: " + errRes.message);
  }

  // 3. Agregar a caché local y refrescar tabla
  directorioDataCache.push({
    Codigo: codigo,
    Ubicacion: ubicacion || null,
    Zona: zona || null,
    residentes: nuevoRes ? [nuevoRes] : []
  });
  directorioDataCache.sort((a, b) => (a.Codigo || '').localeCompare(b.Codigo || ''));

  cerrarModalNuevaCasa();
  poblarFiltroZonas();
  actualizarBadgeResumenDirectorio();
  filtrarTablaDirectorio(true);
}

// =========================================================================
// MODAL: GESTIONAR CATEGORÍAS DE RESIDENTES (public.categorias_residentes)
// =========================================================================
function abrirModalCategorias() {
  document.getElementById('inputNuevaCategoria').value = '';
  renderizarListaCategoriasModal();
  document.getElementById('modalCategorias').classList.remove('hidden');
}

function cerrarModalCategorias() {
  document.getElementById('modalCategorias').classList.add('hidden');
}

function renderizarListaCategoriasModal() {
  const cont = document.getElementById('listaCategoriasModal');
  if (!cont) return;

  let html = '';
  categoriasResidentesCache.forEach(cat => {
    const esPropietario = (cat.nombre === 'PROPIETARIO');
    const nombreSafe = (cat.nombre || '').replace(/"/g, '&quot;');

    html += `
      <div class="flex items-center justify-between gap-2 bg-slate-50/70 border border-slate-200/80 rounded-xl px-3 py-2">
        <input type="text" id="editCatNombre_${cat.id}" value="${nombreSafe}" ${esPropietario ? 'disabled' : ''}
          class="flex-1 bg-white border border-slate-200 focus:border-blue-600 disabled:bg-transparent disabled:border-transparent rounded-lg px-2.5 py-1 text-xs font-bold uppercase text-slate-800 outline-none">
        <div class="flex items-center gap-1.5 shrink-0">
          ${esPropietario ? `<span class="text-[10px] font-semibold text-slate-400 px-2">Titular fijo</span>` : `
            <button onclick="actualizarCategoriaResidente(${cat.id}, '${nombreSafe}')"
              class="text-blue-600 hover:bg-blue-50 font-bold text-[11px] px-2.5 py-1 rounded-lg transition-all">
              Guardar
            </button>
            <button onclick="eliminarCategoriaResidente(${cat.id}, '${nombreSafe}')"
              class="text-slate-400 hover:text-rose-600 hover:bg-rose-50 font-semibold text-[11px] px-2 py-1 rounded-lg transition-all">
              Eliminar
            </button>
          `}
        </div>
      </div>
    `;
  });

  cont.innerHTML = html;
}

async function crearCategoriaResidente() {
  const input = document.getElementById('inputNuevaCategoria');
  const nombre = (input?.value || '').trim().toUpperCase();
  if (!nombre) return;

  if (categoriasResidentesCache.some(c => c.nombre.toUpperCase() === nombre)) {
    alert("Esa categoría ya existe.");
    return;
  }

  const nuevoOrden = categoriasResidentesCache.length + 1;
  const { data, error } = await supabaseClient
    .from('categorias_residentes')
    .insert([{ nombre, orden: nuevoOrden }])
    .select()
    .single();

  if (error) {
    alert("Error al crear categoría en Supabase (¿Ya ejecutaste el SQL de categorias_residentes?): " + error.message);
    return;
  }

  categoriasResidentesCache.push(data);
  input.value = '';
  poblarSelectNuevoParentesco();
  renderizarListaCategoriasModal();
}

async function actualizarCategoriaResidente(idCat, nombreAnterior) {
  const input = document.getElementById(`editCatNombre_${idCat}`);
  const nuevoNombre = (input?.value || '').trim().toUpperCase();
  if (!nuevoNombre || nuevoNombre === nombreAnterior) return;

  const { error } = await supabaseClient
    .from('categorias_residentes')
    .update({ nombre: nuevoNombre })
    .eq('id', idCat);

  if (error) {
    alert("Error al renombrar categoría: " + error.message);
    return;
  }

  // Actualizar en caché local (y en cascada a los residentes en memoria)
  const catObj = categoriasResidentesCache.find(c => c.id === idCat);
  if (catObj) catObj.nombre = nuevoNombre;

  directorioDataCache.forEach(casa => {
    (casa.residentes || []).forEach(r => {
      if ((r.parentesco || '').toUpperCase() === nombreAnterior) {
        r.parentesco = nuevoNombre;
      }
    });
  });

  poblarSelectNuevoParentesco();
  renderizarListaCategoriasModal();
  renderizarTablaDirectorio();
}

async function eliminarCategoriaResidente(idCat, nombreCat) {
  if (!confirm(`¿Eliminar la categoría "${nombreCat}"?`)) return;

  const { error } = await supabaseClient
    .from('categorias_residentes')
    .delete()
    .eq('id', idCat);

  if (error) {
    alert("No se puede eliminar porque hay residentes usando esta categoría o hubo un error: " + error.message);
    return;
  }

  categoriasResidentesCache = categoriasResidentesCache.filter(c => c.id !== idCat);
  poblarSelectNuevoParentesco();
  renderizarListaCategoriasModal();
}

// =========================================================================
// MÓDULO 3 Y 4: CELESTES Y VERDES (CONTROLADOR UNIFICADO ULTRA-LIGERO)
// =========================================================================
const FOTOCHECK_CONFIG = {
  celestes: {
    tabla: 'trabajadores_particulares',
    prefijo: 'C',
    titulo: 'Celestes',
    subtitulo: 'Gestión de carnets particulares (C...)',
    singular: 'Celeste'
  },
  verdes: {
    tabla: 'trabajadores_verdes',
    prefijo: 'V',
    titulo: 'Verdes',
    subtitulo: 'Gestión de carnets verdes (V...)',
    singular: 'Verde'
  }
};

const fotochecksCache = { celestes: [], verdes: [] };
const fotochecksCargado = { celestes: false, verdes: false };
let fotochecksFiltrados = [];
let moduloFotocheckActual = 'celestes';
let paginaActualFotochecks = 1;
const ITEMS_POR_PAGINA_FOTO = 25;
let codigoFotocheckEdicion = null;

async function activarModuloFotochecks(tipo) {
  moduloFotocheckActual = (tipo === 'verdes') ? 'verdes' : 'celestes';
  const cfg = FOTOCHECK_CONFIG[moduloFotocheckActual];

  const tituloEl = document.getElementById('tituloVistaFotochecks');
  const subtituloEl = document.getElementById('subtituloVistaFotochecks');
  const btnNuevoEl = document.getElementById('btnNuevoFotocheck');
  const inputBuscarEl = document.getElementById('inputBuscarFotochecks');

  if (tituloEl) tituloEl.textContent = cfg.titulo;
  if (subtituloEl) subtituloEl.textContent = cfg.subtitulo;
  if (btnNuevoEl) btnNuevoEl.innerHTML = `<span>+ Nuevo ${cfg.singular}</span>`;
  if (inputBuscarEl) {
    inputBuscarEl.value = '';
    inputBuscarEl.placeholder = `Buscar por código (${cfg.prefijo}1, ${cfg.prefijo}10...), nombre o DNI...`;
  }

  paginaActualFotochecks = 1;

  if (!fotochecksCargado[moduloFotocheckActual]) {
    await cargarDatosFotochecks(moduloFotocheckActual);
  } else {
    actualizarBadgeFotochecks();
    filtrarTablaFotochecks(true);
  }
}

async function cargarDatosFotochecks(tipo) {
  const cfg = FOTOCHECK_CONFIG[tipo];
  mostrarCargando(true);
  const tbody = document.getElementById('tbodyFotochecks');
  if (tbody) {
    tbody.innerHTML = `<tr><td colspan="4" class="py-8 text-center text-slate-400 font-semibold">Cargando ${cfg.titulo.toLowerCase()} desde Supabase...</td></tr>`;
  }

  try {
    let acumulados = [];
    let desde = 0;
    const chunk = 1000;
    let continuar = true;

    while (continuar) {
      const { data, error } = await supabaseClient
        .from(cfg.tabla)
        .select('id, codigo_fotocheck, nombre_completo, dni')
        .range(desde, desde + chunk - 1);

      if (error) {
        console.error(`Error cargando ${cfg.titulo}:`, error);
        if (tbody) tbody.innerHTML = `<tr><td colspan="4" class="py-8 text-center text-rose-500 font-semibold">Error: ${error.message}</td></tr>`;
        return;
      }

      if (!data || data.length === 0) {
        continuar = false;
      } else {
        acumulados = acumulados.concat(data);
        if (data.length < chunk) continuar = false;
        else desde += chunk;
      }
    }

    // Agrupar por codigo_fotocheck (elimina visualmente duplicados legacy de casas)
    const mapaUnicos = {};
    acumulados.forEach(row => {
      const cod = (row.codigo_fotocheck || '').trim().toUpperCase();
      if (!cod) return;

      if (!mapaUnicos[cod]) {
        mapaUnicos[cod] = {
          codigo_fotocheck: cod,
          nombre_completo: (row.nombre_completo || '').trim(),
          dni: (row.dni || '').trim()
        };
      } else {
        if (!mapaUnicos[cod].nombre_completo && row.nombre_completo) {
          mapaUnicos[cod].nombre_completo = row.nombre_completo.trim();
        }
        if (!mapaUnicos[cod].dni && row.dni) {
          mapaUnicos[cod].dni = row.dni.trim();
        }
      }
    });

    fotochecksCache[tipo] = ordenarFotochecks(Object.values(mapaUnicos));
    fotochecksCargado[tipo] = true;

    if (moduloFotocheckActual === tipo) {
      actualizarBadgeFotochecks();
      filtrarTablaFotochecks(true);
    }
  } catch (err) {
    console.error(`Excepción cargando ${cfg.titulo}:`, err);
  } finally {
    mostrarCargando(false);
  }
}

function ordenarFotochecks(lista) {
  return [...lista].sort((a, b) =>
    (a.codigo_fotocheck || '').localeCompare(b.codigo_fotocheck || '', undefined, {
      numeric: true,
      sensitivity: 'base'
    })
  );
}

function actualizarBadgeFotochecks() {
  const badge = document.getElementById('badgeResumenFotochecks');
  if (!badge) return;
  const total = (fotochecksCache[moduloFotocheckActual] || []).length;
  badge.textContent = `${total} carnets`;
}

function filtrarTablaFotochecks(resetPage = false) {
  if (resetPage) paginaActualFotochecks = 1;
  const q = normalizarTextoBusqueda(document.getElementById('inputBuscarFotochecks')?.value);
  const lista = fotochecksCache[moduloFotocheckActual] || [];

  fotochecksFiltrados = !q
    ? lista
    : lista.filter(item =>
        normalizarTextoBusqueda(item.codigo_fotocheck).includes(q) ||
        normalizarTextoBusqueda(item.nombre_completo).includes(q) ||
        normalizarTextoBusqueda(item.dni).includes(q)
      );

  renderizarTablaFotochecks();
}

function cambiarPaginaFotochecks(delta) {
  const totalPaginas = Math.max(1, Math.ceil(fotochecksFiltrados.length / ITEMS_POR_PAGINA_FOTO));
  const nueva = paginaActualFotochecks + delta;
  if (nueva >= 1 && nueva <= totalPaginas) {
    paginaActualFotochecks = nueva;
    renderizarTablaFotochecks();
  }
}

function renderizarTablaFotochecks() {
  const tbody = document.getElementById('tbodyFotochecks');
  const infoPag = document.getElementById('infoPaginacionFotochecks');
  const btnPrev = document.getElementById('btnPrevFoto');
  const btnNext = document.getElementById('btnNextFoto');
  if (!tbody) return;

  const total = fotochecksFiltrados.length;
  if (total === 0) {
    tbody.innerHTML = `<tr><td colspan="4" class="py-8 text-center text-slate-400 font-medium">No se encontraron carnets con ese criterio.</td></tr>`;
    if (infoPag) infoPag.textContent = 'Mostrando 0 de 0';
    if (btnPrev) btnPrev.disabled = true;
    if (btnNext) btnNext.disabled = true;
    return;
  }

  const totalPaginas = Math.max(1, Math.ceil(total / ITEMS_POR_PAGINA_FOTO));
  if (paginaActualFotochecks > totalPaginas) paginaActualFotochecks = totalPaginas;

  const inicio = (paginaActualFotochecks - 1) * ITEMS_POR_PAGINA_FOTO;
  const fin = Math.min(inicio + ITEMS_POR_PAGINA_FOTO, total);
  const paginaItems = fotochecksFiltrados.slice(inicio, fin);

  if (infoPag) infoPag.textContent = `Mostrando ${inicio + 1}–${fin} de ${total} carnets`;
  if (btnPrev) btnPrev.disabled = (paginaActualFotochecks <= 1);
  if (btnNext) btnNext.disabled = (paginaActualFotochecks >= totalPaginas);

  let html = '';
  paginaItems.forEach(item => {
    const codEscapado = (item.codigo_fotocheck || '').replace(/'/g, "\\'");
    html += `
      <tr class="hover:bg-blue-50/30 transition-colors">
        <td class="py-3 px-4 align-middle">
          <span class="inline-block font-bold text-xs px-2.5 py-0.5 rounded-lg border bg-blue-50 text-blue-700 border-blue-200/80">
            ${item.codigo_fotocheck}
          </span>
        </td>
        <td class="py-3 px-4 align-middle font-semibold text-slate-800">
          ${item.nombre_completo || '<span class="text-slate-300">—</span>'}
        </td>
        <td class="py-3 px-4 align-middle font-medium text-slate-600">
          ${item.dni || '<span class="text-slate-300">—</span>'}
        </td>
        <td class="py-3 px-4 align-middle text-right">
          <button onclick="abrirModalFotocheck('${codEscapado}')"
            class="text-blue-600 hover:text-blue-800 hover:bg-blue-50 font-bold text-xs px-2.5 py-1 rounded-lg transition-all">
            Editar
          </button>
        </td>
      </tr>
    `;
  });

  tbody.innerHTML = html;
}

function abrirModalFotocheck(codigoExistente = null) {
  const cfg = FOTOCHECK_CONFIG[moduloFotocheckActual];
  codigoFotocheckEdicion = codigoExistente;

  const tituloEl = document.getElementById('modalFotocheckTitulo');
  const subEl = document.getElementById('modalFotocheckSubtitulo');
  const inpCodigo = document.getElementById('inputFotoCodigo');
  const inpNombre = document.getElementById('inputFotoNombre');
  const inpDni = document.getElementById('inputFotoDni');
  const btnEliminar = document.getElementById('btnEliminarFotocheck');

  if (codigoExistente) {
    const item = (fotochecksCache[moduloFotocheckActual] || []).find(f => f.codigo_fotocheck === codigoExistente);
    if (!item) return;

    if (tituloEl) tituloEl.textContent = `Editar ${cfg.singular} — ${item.codigo_fotocheck}`;
    if (subEl) subEl.textContent = `Actualiza los datos directamente en ${cfg.tabla}`;
    inpCodigo.value = item.codigo_fotocheck;
    inpNombre.value = item.nombre_completo || '';
    inpDni.value = item.dni || '';
    if (btnEliminar) btnEliminar.classList.remove('hidden');
  } else {
    if (tituloEl) tituloEl.textContent = `Nuevo ${cfg.singular}`;
    if (subEl) subEl.textContent = `Se guardará directamente en ${cfg.tabla}`;
    inpCodigo.value = cfg.prefijo;
    inpNombre.value = '';
    inpDni.value = '';
    if (btnEliminar) btnEliminar.classList.add('hidden');
  }

  document.getElementById('modalFotocheck').classList.remove('hidden');
  setTimeout(() => (codigoExistente ? inpNombre : inpCodigo).focus(), 50);
}

function cerrarModalFotocheck() {
  document.getElementById('modalFotocheck').classList.add('hidden');
  codigoFotocheckEdicion = null;
}

async function guardarFotocheck() {
  const cfg = FOTOCHECK_CONFIG[moduloFotocheckActual];
  const codigo = document.getElementById('inputFotoCodigo').value.trim().toUpperCase();
  const nombre = document.getElementById('inputFotoNombre').value.trim().toUpperCase();
  const dni = document.getElementById('inputFotoDni').value.trim();
  const btn = document.getElementById('btnGuardarFotocheck');

  if (!codigo || !nombre) {
    alert("El código de carnet y el nombre completo son obligatorios.");
    return;
  }

  const listaActual = fotochecksCache[moduloFotocheckActual] || [];
  if (codigo !== codigoFotocheckEdicion && listaActual.some(f => f.codigo_fotocheck === codigo)) {
    alert(`El código ${codigo} ya existe en ${cfg.titulo}.`);
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Guardando...';

  try {
    if (codigoFotocheckEdicion) {
      // Actualiza todas las filas asociadas a ese codigo_fotocheck (compatibilidad pre-limpieza)
      const { error } = await supabaseClient
        .from(cfg.tabla)
        .update({
          codigo_fotocheck: codigo,
          nombre_completo: nombre,
          dni: dni || null
        })
        .eq('codigo_fotocheck', codigoFotocheckEdicion);

      if (error) {
        alert("Error al actualizar carnet: " + error.message);
        return;
      }

      const item = listaActual.find(f => f.codigo_fotocheck === codigoFotocheckEdicion);
      if (item) {
        item.codigo_fotocheck = codigo;
        item.nombre_completo = nombre;
        item.dni = dni || '';
      }
    } else {
      const { error } = await supabaseClient
        .from(cfg.tabla)
        .insert([{
          codigo_fotocheck: codigo,
          nombre_completo: nombre,
          dni: dni || null
        }]);

      if (error) {
        alert("Error al registrar carnet: " + error.message);
        return;
      }

      listaActual.push({
        codigo_fotocheck: codigo,
        nombre_completo: nombre,
        dni: dni || ''
      });
    }

    fotochecksCache[moduloFotocheckActual] = ordenarFotochecks(listaActual);
    cerrarModalFotocheck();
    actualizarBadgeFotochecks();
    filtrarTablaFotochecks(false);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Guardar';
  }
}

async function eliminarFotocheck() {
  if (!codigoFotocheckEdicion) return;
  const cfg = FOTOCHECK_CONFIG[moduloFotocheckActual];
  const listaActual = fotochecksCache[moduloFotocheckActual] || [];
  const item = listaActual.find(f => f.codigo_fotocheck === codigoFotocheckEdicion);
  const desc = item ? `${item.codigo_fotocheck} (${item.nombre_completo})` : codigoFotocheckEdicion;

  if (!confirm(`¿Seguro que deseas eliminar el carnet ${desc} de ${cfg.titulo}?`)) {
    return;
  }

  const { error } = await supabaseClient
    .from(cfg.tabla)
    .delete()
    .eq('codigo_fotocheck', codigoFotocheckEdicion);

  if (error) {
    alert("Error al eliminar carnet: " + error.message);
    return;
  }

  fotochecksCache[moduloFotocheckActual] = listaActual.filter(f => f.codigo_fotocheck !== codigoFotocheckEdicion);
  cerrarModalFotocheck();
  actualizarBadgeFotochecks();
  filtrarTablaFotochecks(false);
}

// =========================================================================
// MÓDULO 5: INQUILINOS E INVITADOS (VERANO 2027)
// =========================================================================
const TEMPORADA_INQUILINOS_ACTUAL = 'VERANO_2027';
const ITEMS_POR_PAGINA_INQ = 50;

let inquilinosCache = [];
let inquilinosFiltrados = [];
let inquilinosMeta = null;
let inquilinosCargado = false;
let filtroEstadoInquilinos = 'TODOS';
let paginaActualInquilinos = 1;
let idInquilinoEdicion = null;
let pendingImportInquilinos = null; // { meta, nuevos, modificados, sinCambio, bajas, alertas }
let mapaCasasDirectorioInq = {}; // { [CODIGO]: { codigo, propietario, ubicacion, zona } }

function escHtmlInq(valor) {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function obtenerFechaHoyLimaISO() {
  // sv-SE devuelve YYYY-MM-DD en zona horaria America/Lima
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Lima' });
}

function formatISODateCorta(iso) {
  if (!iso) return '—';
  const partes = String(iso).slice(0, 10).split('-');
  if (partes.length !== 3) return iso;
  return `${partes[2]}/${partes[1]}/${partes[0]}`;
}

function normalizarCodigoCasaInq(codigo) {
  return String(codigo || '').trim().toUpperCase().replace(/\s+/g, '');
}

function normalizarOrdenInq(orden) {
  return String(orden || '').trim().toUpperCase().replace(/\s+/g, '');
}

function normalizarEstadoInq(valor) {
  return String(valor || '').trim().toUpperCase().replace(/\s+/g, ' ');
}

function construirMapaCasasDirectorioInq() {
  mapaCasasDirectorioInq = {};
  (directorioDataCache || []).forEach(c => {
    const cod = normalizarCodigoCasaInq(c.Codigo);
    if (!cod) return;
    const residentes = Array.isArray(c.residentes) ? c.residentes : [];
    const titular = residentes.find(r => (r.parentesco || '').toUpperCase() === 'PROPIETARIO')
      || residentes[0]
      || null;
    mapaCasasDirectorioInq[cod] = {
      codigo: c.Codigo,
      propietario: titular ? (titular.nombre_completo || '').trim() : '',
      ubicacion: (c.Ubicacion || '').trim(),
      zona: (c.Zona || '').trim()
    };
  });

  const dl = document.getElementById('datalistCasasInq');
  if (dl) {
    dl.innerHTML = Object.values(mapaCasasDirectorioInq)
      .sort((a, b) => a.codigo.localeCompare(b.codigo))
      .map(c => `<option value="${escHtmlInq(c.codigo)}">${escHtmlInq(c.propietario || c.ubicacion || '')}</option>`)
      .join('');
  }
}

async function asegurarDirectorioParaInquilinos() {
  if (!directorioCargado || !directorioDataCache || directorioDataCache.length === 0) {
    const { data, error } = await supabaseClient
      .from('directorio')
      .select('Codigo, Ubicacion, Zona, residentes ( id, codigo_casa, nombre_completo, parentesco, dni, celular, activo )')
      .order('Codigo', { ascending: true });

    if (!error && data) {
      directorioDataCache = data.map(c => ({
        ...c,
        residentes: Array.isArray(c.residentes) ? c.residentes : []
      }));
      directorioCargado = true;
      poblarFiltroZonas();
      actualizarBadgeResumenDirectorio();
    }
  }
  construirMapaCasasDirectorioInq();
}

async function cargarDatosInquilinos(forzar = false) {
  if (inquilinosCargado && !forzar) {
    construirMapaCasasDirectorioInq();
    actualizarBannerMetaInquilinos();
    actualizarContadoresInquilinos();
    filtrarTablaInquilinos(false);
    return;
  }

  mostrarCargando(true);
  const tbody = document.getElementById('tbodyInquilinos');
  if (tbody) {
    tbody.innerHTML = `<tr><td colspan="6" class="py-8 text-center text-slate-400 font-bold">Cargando padrón de inquilinos desde Supabase...</td></tr>`;
  }

  try {
    await asegurarDirectorioParaInquilinos();

    const [{ data: metaData, error: metaErr }, { data: rowsData, error: rowsErr }] = await Promise.all([
      supabaseClient
        .from('inquilinos_meta')
        .select('*')
        .eq('temporada', TEMPORADA_INQUILINOS_ACTUAL)
        .maybeSingle(),
      obtenerTodosInquilinosPaginados()
    ]);

    if (metaErr) {
      console.error('Error cargando meta de inquilinos:', metaErr);
    }
    if (rowsErr) {
      console.error('Error cargando inquilinos:', rowsErr);
      if (tbody) tbody.innerHTML = `<tr><td colspan="6" class="py-8 text-center text-rose-500 font-bold">Error al cargar inquilinos: ${escHtmlInq(rowsErr.message)}</td></tr>`;
      return;
    }

    inquilinosMeta = metaData || null;
    inquilinosCache = rowsData || [];
    inquilinosCargado = true;

    actualizarBannerMetaInquilinos();
    actualizarContadoresInquilinos();
    filtrarTablaInquilinos(forzar);
  } catch (err) {
    console.error('Excepción cargando inquilinos:', err);
  } finally {
    mostrarCargando(false);
  }
}

async function obtenerTodosInquilinosPaginados() {
  let acumulados = [];
  let desde = 0;
  const chunk = 1000;

  while (true) {
    const { data, error } = await supabaseClient
      .from('inquilinos_temporada')
      .select('*')
      .eq('temporada', TEMPORADA_INQUILINOS_ACTUAL)
      .order('codigo_casa', { ascending: true })
      .order('numero_orden', { ascending: true })
      .range(desde, desde + chunk - 1);

    if (error) return { data: null, error };
    if (!data || data.length === 0) break;

    acumulados = acumulados.concat(data);
    if (data.length < chunk) break;
    desde += chunk;
  }

  return { data: acumulados, error: null };
}

function actualizarBannerMetaInquilinos() {
  const badge = document.getElementById('badgeMetaInquilinos');
  const badgeTemp = document.getElementById('badgeTemporadaInquilinos');
  if (badgeTemp && inquilinosMeta?.titulo) {
    badgeTemp.textContent = inquilinosMeta.titulo;
  }
  if (!badge) return;

  if (!inquilinosMeta || (!inquilinosMeta.fecha_excel && !inquilinosMeta.updated_at)) {
    badge.textContent = 'Sin cargas aún';
    return;
  }

  const partes = [];
  if (inquilinosMeta.fecha_excel) {
    partes.push(inquilinosMeta.fecha_excel);
  }
  if (inquilinosMeta.hora_excel) {
    partes.push(inquilinosMeta.hora_excel);
  }

  let texto = partes.length > 0 ? `Excel Lima: ${partes.join(' ')}` : 'Sin Excel cargado';

  if (inquilinosMeta.ultima_fuente === 'WHATSAPP' && inquilinosMeta.updated_at) {
    const dt = new Date(inquilinosMeta.updated_at);
    const ajusteStr = dt.toLocaleString('es-PE', {
      timeZone: 'America/Lima',
      day: '2-digit',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    });
    texto += ` · Ajuste: ${ajusteStr}`;
  } else if (partes.length === 0 && inquilinosMeta.updated_at) {
    const dt = new Date(inquilinosMeta.updated_at);
    texto = `Actualizado: ${dt.toLocaleString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}`;
  }

  badge.textContent = texto;
}

function calcularEstadoInquilino(rec, hoyISO = obtenerFechaHoyLimaISO()) {
  if (rec.activo === false) {
    return {
      key: 'INACTIVOS',
      label: 'DE BAJA',
      badgeCls: 'bg-slate-100 text-slate-600 border-slate-300',
      dotCls: 'bg-slate-400',
      sub: rec.cambio_reciente || 'Inactivo'
    };
  }

  const exp = normalizarEstadoInq(rec.expediente_aprobado);
  const aut = normalizarEstadoInq(rec.ingreso_autorizado);

  if (aut.includes('CANCEL') || exp.includes('CANCEL')) {
    return {
      key: 'CANCELADO',
      label: 'ALQUILER CANCELADO',
      badgeCls: 'bg-red-100 text-red-900 border-red-300',
      dotCls: 'bg-red-600',
      sub: ''
    };
  }

  if (aut !== 'OK') {
    return {
      key: 'NO_AUTORIZADO',
      label: aut === 'NO' ? 'NO AUTORIZADO' : (aut || 'PENDIENTE'),
      badgeCls: 'bg-rose-50 text-rose-700 border-rose-200',
      dotCls: 'bg-rose-500',
      sub: exp ? `Exp: ${exp}` : ''
    };
  }

  // Ingreso autorizado === 'OK': evaluar fechas
  const ing = rec.ingreso_programado ? String(rec.ingreso_programado).slice(0, 10) : '';
  const sal = rec.salida_programada ? String(rec.salida_programada).slice(0, 10) : '';

  if (sal && sal < hoyISO) {
    return {
      key: 'VENCIDO',
      label: 'VENCIDO',
      badgeCls: 'bg-slate-100 text-slate-600 border-slate-300',
      dotCls: 'bg-slate-500',
      sub: `Salió ${formatISODateCorta(sal)}`
    };
  }

  if (ing && ing > hoyISO) {
    return {
      key: 'PROXIMO',
      label: 'AÚN NO INICIA',
      badgeCls: 'bg-amber-50 text-amber-800 border-amber-200',
      dotCls: 'bg-amber-500',
      sub: `Ingresa ${formatISODateCorta(ing)}`
    };
  }

  return {
    key: 'AUTORIZADO_HOY',
    label: 'AUTORIZADO HOY',
    badgeCls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dotCls: 'bg-emerald-500',
    sub: ''
  };
}

function obtenerPropietarioMostrarInq(rec) {
  const cod = normalizarCodigoCasaInq(rec.codigo_casa);
  const dirInfo = mapaCasasDirectorioInq[cod];
  if (dirInfo && dirInfo.propietario) {
    return { nombre: dirInfo.propietario, fuente: 'DIRECTORIO', ubicacion: dirInfo.ubicacion, zona: dirInfo.zona };
  }
  return { nombre: rec.propietario_excel || 'Sin propietario', fuente: 'EXCEL', ubicacion: dirInfo?.ubicacion || '', zona: dirInfo?.zona || '' };
}

function actualizarContadoresInquilinos() {
  const hoyISO = obtenerFechaHoyLimaISO();
  const cnt = {
    TODOS: 0,
    AUTORIZADO_HOY: 0,
    PROXIMO: 0,
    NO_AUTORIZADO: 0,
    CANCELADO: 0,
    VENCIDO: 0,
    CAMBIOS: 0,
    INACTIVOS: 0
  };

  inquilinosCache.forEach(rec => {
    if (rec.activo === false) {
      cnt.INACTIVOS++;
      return;
    }
    cnt.TODOS++;
    const est = calcularEstadoInquilino(rec, hoyISO);
    if (cnt[est.key] !== undefined) cnt[est.key]++;
    if (rec.es_nuevo || rec.cambio_reciente || rec.origen_ultimo_cambio === 'WHATSAPP') {
      cnt.CAMBIOS++;
    }
  });

  const mapIds = {
    cntInqTodos: cnt.TODOS,
    cntInqAutHoy: cnt.AUTORIZADO_HOY,
    cntInqProximo: cnt.PROXIMO,
    cntInqNoAut: cnt.NO_AUTORIZADO,
    cntInqCancelado: cnt.CANCELADO,
    cntInqVencido: cnt.VENCIDO,
    cntInqCambios: cnt.CAMBIOS,
    cntInqInactivos: cnt.INACTIVOS
  };
  Object.entries(mapIds).forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  });
}

const ESTILOS_CHIPS_INQ = {
  TODOS: {
    activo: 'inq-chip px-3 py-1.5 rounded-xl text-xs font-bold border bg-blue-600 text-white border-blue-600 shadow-sm transition-all',
    inactivo: 'inq-chip px-3 py-1.5 rounded-xl text-xs font-bold border bg-white text-blue-700 border-blue-200 hover:bg-blue-50 transition-all'
  },
  AUTORIZADO_HOY: {
    activo: 'inq-chip px-3 py-1.5 rounded-xl text-xs font-bold border bg-emerald-600 text-white border-emerald-600 shadow-sm transition-all',
    inactivo: 'inq-chip px-3 py-1.5 rounded-xl text-xs font-bold border bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50 transition-all'
  },
  PROXIMO: {
    activo: 'inq-chip px-3 py-1.5 rounded-xl text-xs font-bold border bg-amber-500 text-white border-amber-500 shadow-sm transition-all',
    inactivo: 'inq-chip px-3 py-1.5 rounded-xl text-xs font-bold border bg-white text-amber-700 border-amber-200 hover:bg-amber-50 transition-all'
  },
  NO_AUTORIZADO: {
    activo: 'inq-chip px-3 py-1.5 rounded-xl text-xs font-bold border bg-rose-600 text-white border-rose-600 shadow-sm transition-all',
    inactivo: 'inq-chip px-3 py-1.5 rounded-xl text-xs font-bold border bg-white text-rose-700 border-rose-200 hover:bg-rose-50 transition-all'
  },
  CANCELADO: {
    activo: 'inq-chip px-3 py-1.5 rounded-xl text-xs font-bold border bg-red-700 text-white border-red-700 shadow-sm transition-all',
    inactivo: 'inq-chip px-3 py-1.5 rounded-xl text-xs font-bold border bg-white text-red-800 border-red-200 hover:bg-red-50 transition-all'
  },
  VENCIDO: {
    activo: 'inq-chip px-3 py-1.5 rounded-xl text-xs font-bold border bg-slate-600 text-white border-slate-600 shadow-sm transition-all',
    inactivo: 'inq-chip px-3 py-1.5 rounded-xl text-xs font-bold border bg-white text-slate-600 border-slate-200 hover:bg-slate-100 transition-all'
  },
  CAMBIOS: {
    activo: 'inq-chip px-3 py-1.5 rounded-xl text-xs font-bold border bg-indigo-600 text-white border-indigo-600 shadow-sm transition-all',
    inactivo: 'inq-chip px-3 py-1.5 rounded-xl text-xs font-bold border bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50 transition-all'
  },
  INACTIVOS: {
    activo: 'inq-chip px-3 py-1.5 rounded-xl text-xs font-bold border bg-slate-500 text-white border-slate-500 shadow-sm transition-all',
    inactivo: 'inq-chip px-3 py-1.5 rounded-xl text-xs font-bold border bg-white text-slate-500 border-slate-200 hover:bg-slate-100 transition-all'
  }
};

function seleccionarFiltroEstadoInquilinos(filtro) {
  filtroEstadoInquilinos = filtro || 'TODOS';

  document.querySelectorAll('.inq-chip').forEach(btn => {
    const key = btn.getAttribute('data-filtro');
    const st = ESTILOS_CHIPS_INQ[key];
    if (st) {
      btn.className = (key === filtroEstadoInquilinos) ? st.activo : st.inactivo;
    }
  });

  filtrarTablaInquilinos(true);
}

function filtrarTablaInquilinos(resetPage = false) {
  if (resetPage) paginaActualInquilinos = 1;
  const q = normalizarTextoBusqueda(document.getElementById('inputBuscarInquilinos')?.value);
  const hoyISO = obtenerFechaHoyLimaISO();

  inquilinosFiltrados = inquilinosCache.filter(rec => {
    const est = calcularEstadoInquilino(rec, hoyISO);

    if (filtroEstadoInquilinos === 'INACTIVOS') {
      if (rec.activo !== false) return false;
    } else if (filtroEstadoInquilinos === 'CAMBIOS') {
      if (rec.activo === false) return false;
      if (!rec.es_nuevo && !rec.cambio_reciente && rec.origen_ultimo_cambio !== 'WHATSAPP') return false;
    } else if (filtroEstadoInquilinos === 'TODOS') {
      if (rec.activo === false) return false;
    } else {
      if (rec.activo === false) return false;
      if (est.key !== filtroEstadoInquilinos) return false;
    }

    if (!q) return true;

    const propInfo = obtenerPropietarioMostrarInq(rec);
    return (
      normalizarTextoBusqueda(rec.numero_orden).includes(q) ||
      normalizarTextoBusqueda(rec.codigo_casa).includes(q) ||
      normalizarTextoBusqueda(rec.nombre_completo).includes(q) ||
      normalizarTextoBusqueda(propInfo.nombre).includes(q) ||
      normalizarTextoBusqueda(rec.propietario_excel).includes(q) ||
      normalizarTextoBusqueda(rec.observacion).includes(q)
    );
  });

  renderizarTablaInquilinos();
}

function cambiarPaginaInquilinos(delta) {
  const totalPaginas = Math.max(1, Math.ceil(inquilinosFiltrados.length / ITEMS_POR_PAGINA_INQ));
  const nueva = paginaActualInquilinos + delta;
  if (nueva >= 1 && nueva <= totalPaginas) {
    paginaActualInquilinos = nueva;
    renderizarTablaInquilinos();
  }
}

function renderizarTablaInquilinos() {
  const tbody = document.getElementById('tbodyInquilinos');
  const infoPag = document.getElementById('infoPaginacionInquilinos');
  const btnPrev = document.getElementById('btnPrevInq');
  const btnNext = document.getElementById('btnNextInq');
  if (!tbody) return;

  const total = inquilinosFiltrados.length;
  if (total === 0) {
    const qVal = (document.getElementById('inputBuscarInquilinos')?.value || '').trim();
    let msg = inquilinosCache.length === 0
      ? 'Aún no hay registros cargados. Haz clic en "Importar Excel" para cargar el padrón.'
      : 'No se encontraron registros con ese filtro.';
    if (inquilinosCache.length > 0 && qVal && filtroEstadoInquilinos !== 'TODOS') {
      msg = `No se encontró "${escHtmlInq(qVal)}" en este filtro. <button onclick="seleccionarFiltroEstadoInquilinos('TODOS')" class="ml-1 text-blue-600 font-bold underline hover:text-blue-800">Buscar en Todos</button>`;
    }
    tbody.innerHTML = `<tr><td colspan="6" class="py-8 text-center text-slate-400 font-medium">${msg}</td></tr>`;
    if (infoPag) infoPag.textContent = 'Mostrando 0 de 0';
    if (btnPrev) btnPrev.disabled = true;
    if (btnNext) btnNext.disabled = true;
    return;
  }

  const totalPaginas = Math.max(1, Math.ceil(total / ITEMS_POR_PAGINA_INQ));
  if (paginaActualInquilinos > totalPaginas) paginaActualInquilinos = totalPaginas;

  const inicio = (paginaActualInquilinos - 1) * ITEMS_POR_PAGINA_INQ;
  const fin = Math.min(inicio + ITEMS_POR_PAGINA_INQ, total);
  const items = inquilinosFiltrados.slice(inicio, fin);
  const hoyISO = obtenerFechaHoyLimaISO();

  if (infoPag) infoPag.textContent = `Mostrando ${inicio + 1}–${fin} de ${total} registros`;
  if (btnPrev) btnPrev.disabled = (paginaActualInquilinos <= 1);
  if (btnNext) btnNext.disabled = (paginaActualInquilinos >= totalPaginas);

  tbody.innerHTML = items.map(rec => {
    const est = calcularEstadoInquilino(rec, hoyISO);
    const prop = obtenerPropietarioMostrarInq(rec);
    const tagFuenteProp = prop.fuente === 'EXCEL'
      ? `<span class="text-[9px] font-bold px-1 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 ml-1" title="No encontrado en residentes">Excel</span>`
      : '';

    const tagsCambio = [];
    if (rec.es_nuevo) {
      tagsCambio.push(`<span class="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-lime-100 text-lime-800 border border-lime-300">NUEVO</span>`);
    }
    if (rec.origen_ultimo_cambio === 'WHATSAPP') {
      tagsCambio.push(`<span class="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">WHATSAPP</span>`);
    }
    if (rec.cambio_reciente) {
      tagsCambio.push(`<span class="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">${escHtmlInq(rec.cambio_reciente)}</span>`);
    }

    const obsHtml = rec.observacion
      ? `<div class="text-[11px] text-slate-500 mt-0.5 italic">${escHtmlInq(rec.observacion)}</div>`
      : '';

    return `
      <tr class="hover:bg-blue-50/30 transition-colors ${rec.activo === false ? 'opacity-65' : ''}">
        <td class="py-3 px-4 align-top font-bold text-slate-500 whitespace-nowrap">
          ${escHtmlInq(rec.numero_orden)}
        </td>
        <td class="py-3 px-4 align-top">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="inline-block font-extrabold text-[11px] px-2 py-0.5 rounded-md border bg-blue-50 text-blue-700 border-blue-200/80">${escHtmlInq(rec.codigo_casa)}</span>
            ${prop.zona ? `<span class="text-[10px] font-semibold text-slate-400">${escHtmlInq(prop.zona)}</span>` : ''}
          </div>
          <div class="text-[11px] font-semibold text-slate-700 mt-1 leading-tight" title="${escHtmlInq(prop.ubicacion)}">
            ${escHtmlInq(prop.nombre)}${tagFuenteProp}
          </div>
        </td>
        <td class="py-3 px-4 align-top">
          <div class="font-bold text-slate-900 leading-tight">${escHtmlInq(rec.nombre_completo)}</div>
          ${tagsCambio.length ? `<div class="flex flex-wrap gap-1 mt-1">${tagsCambio.join('')}</div>` : ''}
          ${obsHtml}
        </td>
        <td class="py-3 px-4 align-top text-[11px] font-semibold text-slate-600 whitespace-nowrap">
          <div><span class="text-slate-400 font-medium">In:</span> ${formatISODateCorta(rec.ingreso_programado)}</div>
          <div><span class="text-slate-400 font-medium">Out:</span> ${formatISODateCorta(rec.salida_programada)}</div>
        </td>
        <td class="py-3 px-4 align-top">
          <span class="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase px-2 py-1 rounded-lg border ${est.badgeCls}">
            <span class="w-1.5 h-1.5 rounded-full ${est.dotCls}"></span>
            ${escHtmlInq(est.label)}
          </span>
          ${est.sub ? `<div class="text-[10px] font-semibold text-slate-500 mt-1">${escHtmlInq(est.sub)}</div>` : ''}
        </td>
        <td class="py-3 px-4 align-top text-right">
          <button onclick="abrirModalInquilino(${rec.id})"
            class="text-blue-600 hover:text-blue-800 hover:bg-blue-50 font-bold text-xs px-2.5 py-1 rounded-lg transition-all">
            Editar
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

// =========================================================================
// IMPORTADOR DE EXCEL (.XLSX) CON VISTA PREVIA DE DIFERENCIAS
// =========================================================================
function convertirCeldaFechaExcelAISO(cell) {
  if (!cell) return null;
  const v = cell.v;
  if (v === null || v === undefined || v === '') return null;

  // Número serial de Excel (sin desfase de zona horaria)
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const parsed = XLSX.SSF.parse_date_code(v);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }

  // Objeto Date
  if (v instanceof Date && !isNaN(v.getTime())) {
    const y = v.getUTCFullYear();
    const m = v.getUTCMonth() + 1;
    const d = v.getUTCDate();
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  // Texto (DD/MM/YYYY, D/M/YYYY o YYYY-MM-DD)
  const str = String(cell.w || v).trim();
  let m = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (m) {
    let anio = m[3];
    if (anio.length === 2) anio = '20' + anio;
    return `${anio}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  m = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  return null;
}

function convertirCeldaHoraExcelATexto(cell) {
  if (!cell) return '';
  if (cell.w) return String(cell.w).trim();
  const v = cell.v;
  if (typeof v === 'number' && v >= 0 && v < 2) {
    const totalMin = Math.round((v % 1) * 24 * 60);
    let h = Math.floor(totalMin / 60);
    const min = totalMin % 60;
    const ampm = h >= 12 ? 'p. m.' : 'a. m.';
    h = h % 12;
    if (h === 0) h = 12;
    return `${h}:${String(min).padStart(2, '0')} ${ampm}`;
  }
  return String(v || '').trim();
}

function propietarioPareceDiferenteInq(excelProp, dirProp) {
  if (!excelProp || !dirProp) return false;
  const stopwords = new Set(['DE', 'DEL', 'LA', 'LAS', 'LOS', 'Y', 'E', 'VDA', 'VDA.', 'VIUDA', 'MC', 'MC.', 'SR', 'SRA']);
  const tokens = (s) => normalizarTextoBusqueda(s)
    .replace(/[^A-ZÑ0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 2 && !stopwords.has(w));

  const t1 = tokens(excelProp);
  const t2 = new Set(tokens(dirProp));
  if (t1.length === 0 || t2.size === 0) return false;
  const comunes = t1.filter(w => t2.has(w)).length;
  return comunes === 0;
}

async function procesarArchivoExcelInquilinos(event) {
  const file = event?.target?.files?.[0];
  if (!file) return;

  if (typeof XLSX === 'undefined') {
    alert('La librería Excel (SheetJS) no está cargada. Recarga la página e intenta nuevamente.');
    event.target.value = '';
    return;
  }

  mostrarCargando(true);
  try {
    await asegurarDirectorioParaInquilinos();
    if (!inquilinosCargado) {
      await cargarDatosInquilinos(true);
    }

    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: 'array', cellDates: false });
    const sheetName = wb.SheetNames[0];
    const ws = wb.Sheets[sheetName];
    if (!ws || !ws['!ref']) {
      alert('El archivo Excel no contiene datos.');
      return;
    }

    const range = XLSX.utils.decode_range(ws['!ref']);
    const getCell = (r0, colLetter) => ws[`${colLetter}${r0 + 1}`] || null;
    const getText = (r0, colLetter) => {
      const c = getCell(r0, colLetter);
      if (!c) return '';
      return String(c.w !== undefined && typeof c.v === 'number' && !Number.isInteger(c.v) ? c.w : (c.v ?? '')).trim();
    };

    // Extraer fecha/hora de actualización (K2 y K3)
    const fechaExcel = (ws['K2']?.w || ws['K2']?.v || '').toString().trim();
    const horaExcel = convertirCeldaHoraExcelATexto(ws['K3']);

    // Detectar fila de encabezados (escanea filas 1–12 buscando CONDO + nombre/orden)
    let headerRowIdx = 4; // fila 5 por defecto (base 0)
    let cols = {
      orden: 'A',
      propietario: 'B',
      condo: 'D',
      nombre: 'E',
      ingreso: 'F',
      salida: 'G',
      expediente: 'J',
      autorizado: 'K',
      observacion: 'L'
    };

    for (let r = 0; r <= Math.min(12, range.e.r); r++) {
      const rowTexts = {};
      for (let c = 0; c <= Math.min(20, range.e.c); c++) {
        const letter = XLSX.utils.encode_col(c);
        const txt = normalizarTextoBusqueda(getText(r, letter));
        if (txt) rowTexts[letter] = txt;
      }
      const condoCol = Object.keys(rowTexts).find(l => rowTexts[l].includes('CONDO'));
      const ordenCol = Object.keys(rowTexts).find(l => rowTexts[l].includes('ORDEN'));
      const nombreCol = Object.keys(rowTexts).find(l => rowTexts[l].includes('APELLIDO') || rowTexts[l].includes('INQUILINO'));
      if (condoCol && (ordenCol || nombreCol)) {
        headerRowIdx = r;
        cols = {
          orden: ordenCol || 'A',
          propietario: Object.keys(rowTexts).find(l => rowTexts[l].includes('PROPIETARIO') || rowTexts[l].includes('SOCIO')) || 'B',
          condo: condoCol,
          nombre: nombreCol || 'E',
          ingreso: Object.keys(rowTexts).find(l => rowTexts[l].includes('INGRESO') && !rowTexts[l].includes('AUTORIZ')) || 'F',
          salida: Object.keys(rowTexts).find(l => rowTexts[l].includes('SALIDA')) || 'G',
          expediente: Object.keys(rowTexts).find(l => rowTexts[l].includes('EXPEDIENTE')) || 'J',
          autorizado: Object.keys(rowTexts).find(l => rowTexts[l].includes('AUTORIZ')) || 'K',
          observacion: Object.keys(rowTexts).find(l => rowTexts[l].includes('OBSERV')) || 'L'
        };
        break;
      }
    }

    // Leer filas de datos agrupadas por N° Orden (permite múltiples períodos con el mismo N° Orden, ej. 068A)
    const gruposPorOrden = new Map();
    const alertas = [];
    let filasLeidas = 0;

    for (let r = headerRowIdx + 1; r <= range.e.r; r++) {
      const ordenRaw = ws[`${cols.orden}${r + 1}`];
      const orden = normalizarOrdenInq(ordenRaw?.w || ordenRaw?.v || '');
      const codigoCasa = normalizarCodigoCasaInq(getText(r, cols.condo));
      const nombre = getText(r, cols.nombre).replace(/\s+/g, ' ').trim();

      // Saltar filas completamente vacías o separadores
      if (!orden && !codigoCasa && !nombre) continue;
      filasLeidas++;

      const filaNum = r + 1;
      if (!orden || !codigoCasa || !nombre) {
        alertas.push({
          tipo: 'error',
          texto: `Fila ${filaNum}: incompleta (Orden="${orden}", Condo="${codigoCasa}", Nombre="${nombre}"). Se omitirá.`
        });
        continue;
      }

      if (!mapaCasasDirectorioInq[codigoCasa]) {
        alertas.push({
          tipo: 'error',
          texto: `Fila ${filaNum} (Orden ${orden}): el código CONDO "${codigoCasa}" NO existe en Directorio. Se omitirá para evitar error.`
        });
        continue;
      }

      const propExcel = getText(r, cols.propietario).replace(/\s+/g, ' ').trim();
      const propDir = mapaCasasDirectorioInq[codigoCasa].propietario;
      if (propExcel && propDir && propietarioPareceDiferenteInq(propExcel, propDir)) {
        alertas.push({
          tipo: 'warn',
          texto: `Fila ${filaNum} (${codigoCasa}): Excel dice "${propExcel}" pero Directorio tiene "${propDir}".`
        });
      }

      const item = {
        temporada: TEMPORADA_INQUILINOS_ACTUAL,
        numero_orden: orden,
        codigo_casa: codigoCasa,
        propietario_excel: propExcel || null,
        nombre_completo: nombre,
        ingreso_programado: convertirCeldaFechaExcelAISO(getCell(r, cols.ingreso)),
        salida_programada: convertirCeldaFechaExcelAISO(getCell(r, cols.salida)),
        expediente_aprobado: normalizarEstadoInq(getText(r, cols.expediente)) || null,
        ingreso_autorizado: normalizarEstadoInq(getText(r, cols.autorizado)) || null,
        observacion: getText(r, cols.observacion) || null,
        _filaNum: filaNum
      };

      if (!gruposPorOrden.has(orden)) gruposPorOrden.set(orden, []);
      gruposPorOrden.get(orden).push(item);
    }

    // Asignar clave_unica determinística por orden + período (ordenado por fecha de ingreso)
    const parsedMap = new Map();
    for (const [orden, listaOrden] of gruposPorOrden.entries()) {
      listaOrden.sort((a, b) => {
        const ia = a.ingreso_programado || '9999-99-99';
        const ib = b.ingreso_programado || '9999-99-99';
        if (ia !== ib) return ia.localeCompare(ib);
        const sa = a.salida_programada || '9999-99-99';
        const sb = b.salida_programada || '9999-99-99';
        if (sa !== sb) return sa.localeCompare(sb);
        if (a.codigo_casa !== b.codigo_casa) return a.codigo_casa.localeCompare(b.codigo_casa);
        return normalizarTextoBusqueda(a.nombre_completo).localeCompare(normalizarTextoBusqueda(b.nombre_completo));
      });

      const firmasVistas = new Set();
      const unicos = [];
      listaOrden.forEach(item => {
        const firma = [
          item.codigo_casa,
          normalizarTextoBusqueda(item.nombre_completo),
          item.ingreso_programado || '',
          item.salida_programada || '',
          item.expediente_aprobado || '',
          item.ingreso_autorizado || '',
          (item.observacion || '').trim()
        ].join('|');
        if (firmasVistas.has(firma)) {
          alertas.push({
            tipo: 'warn',
            texto: `Fila ${item._filaNum} (Orden ${orden}): exactamente idéntica a otra fila del Excel. Se omitirá el duplicado.`
          });
          return;
        }
        firmasVistas.add(firma);
        unicos.push(item);
      });

      if (unicos.length > 1) {
        const resumenCasas = Array.from(new Set(unicos.map(u => u.codigo_casa))).join(', ');
        alertas.push({
          tipo: 'info',
          texto: `N° Orden "${orden}" tiene ${unicos.length} períodos distintos (${resumenCasas}). Se conservarán todos.`
        });
      }

      unicos.forEach((item, idx) => {
        const { _filaNum, ...limpio } = item;
        const claveUnica = `${TEMPORADA_INQUILINOS_ACTUAL}|${orden}|${idx + 1}`;
        parsedMap.set(claveUnica, { ...limpio, clave_unica: claveUnica });
      });
    }

    // Comparar contra cache actual usando clave_unica
    const actualPorClave = new Map();
    inquilinosCache.forEach(rec => {
      const clave = rec.clave_unica || `${TEMPORADA_INQUILINOS_ACTUAL}|${normalizarOrdenInq(rec.numero_orden)}|1`;
      actualPorClave.set(clave, rec);
    });

    const nuevos = [];
    const modificados = [];
    const sinCambio = [];

    for (const [claveUnica, row] of parsedMap.entries()) {
      const prev = actualPorClave.get(claveUnica);
      if (!prev) {
        nuevos.push({ ...row, es_nuevo: true, cambio_reciente: null, origen_ultimo_cambio: 'EXCEL', activo: true });
        continue;
      }

      const diffs = [];
      if (normalizarCodigoCasaInq(prev.codigo_casa) !== row.codigo_casa) {
        diffs.push(`Casa: ${prev.codigo_casa} → ${row.codigo_casa}`);
      }
      if (normalizarTextoBusqueda(prev.nombre_completo) !== normalizarTextoBusqueda(row.nombre_completo)) {
        diffs.push('Nombre actualizado');
      }
      const pIng = prev.ingreso_programado ? String(prev.ingreso_programado).slice(0, 10) : null;
      const pSal = prev.salida_programada ? String(prev.salida_programada).slice(0, 10) : null;
      if (pIng !== row.ingreso_programado) {
        diffs.push(`Ingreso: ${formatISODateCorta(pIng)} → ${formatISODateCorta(row.ingreso_programado)}`);
      }
      if (pSal !== row.salida_programada) {
        diffs.push(`Salida: ${formatISODateCorta(pSal)} → ${formatISODateCorta(row.salida_programado)}`);
      }
      if (normalizarEstadoInq(prev.expediente_aprobado) !== (row.expediente_aprobado || '')) {
        diffs.push(`Exp: ${prev.expediente_aprobado || '—'} → ${row.expediente_aprobado || '—'}`);
      }
      if (normalizarEstadoInq(prev.ingreso_autorizado) !== (row.ingreso_autorizado || '')) {
        diffs.push(`Aut: ${prev.ingreso_autorizado || '—'} → ${row.ingreso_autorizado || '—'}`);
      }
      if ((prev.observacion || '').trim() !== (row.observacion || '').trim()) {
        diffs.push('Observación');
      }
      if (prev.activo === false) {
        diffs.push('Reactivado');
      }

      if (diffs.length > 0) {
        modificados.push({
          ...row,
          es_nuevo: false,
          cambio_reciente: diffs.slice(0, 2).join(' | '),
          origen_ultimo_cambio: 'EXCEL',
          activo: true
        });
      } else {
        // Limpiar flags de cambios previos solo si antes estaban marcados
        sinCambio.push({
          row,
          prev,
          necesitaLimpiarFlag: !!(prev.es_nuevo || prev.cambio_reciente)
        });
      }
    }

    const bajas = inquilinosCache.filter(rec => {
      const clave = rec.clave_unica || `${TEMPORADA_INQUILINOS_ACTUAL}|${normalizarOrdenInq(rec.numero_orden)}|1`;
      return rec.activo !== false && !parsedMap.has(clave);
    });

    pendingImportInquilinos = {
      meta: {
        fileName: file.name,
        fechaExcel: fechaExcel || null,
        horaExcel: horaExcel || null,
        headerRow: headerRowIdx + 1,
        filasLeidas,
        totalValidos: parsedMap.size
      },
      nuevos,
      modificados,
      sinCambio,
      bajas,
      alertas
    };

    renderizarModalPreviewExcel();
  } catch (err) {
    console.error('Error leyendo Excel de inquilinos:', err);
    alert('No se pudo leer el Excel: ' + err.message);
  } finally {
    event.target.value = '';
    mostrarCargando(false);
  }
}

function renderizarModalPreviewExcel() {
  const p = pendingImportInquilinos;
  if (!p) return;

  document.getElementById('previewExcelSubtitulo').textContent = `Archivo: ${p.meta.fileName}`;
  document.getElementById('prevMetaFecha').textContent = p.meta.fechaExcel || 'No detectada';
  document.getElementById('prevMetaHora').textContent = p.meta.horaExcel || 'No detectada';
  document.getElementById('prevMetaTotal').textContent = `${p.meta.totalValidos} válidos / ${p.meta.filasLeidas} filas`;
  document.getElementById('prevMetaHeaderRow').textContent = `Fila ${p.meta.headerRow}`;

  document.getElementById('prevCntNuevos').textContent = p.nuevos.length;
  document.getElementById('prevCntModificados').textContent = p.modificados.length;
  document.getElementById('prevCntSinCambio').textContent = p.sinCambio.length;
  document.getElementById('prevCntBajas').textContent = p.bajas.length;
  document.getElementById('prevCntAlertas').textContent = p.alertas.length;

  // Mostrar opción de baja solo cuando realmente hay registros ausentes
  const wrapBajas = document.getElementById('wrapperDesactivarAusentes');
  const txtBajas = document.getElementById('txtDesactivarAusentes');
  if (wrapBajas) {
    if (p.bajas.length > 0) {
      wrapBajas.classList.remove('hidden');
      if (txtBajas) {
        txtBajas.textContent = p.bajas.length === 1
          ? 'Ocultar 1 registro que ya no viene en este Excel'
          : `Ocultar ${p.bajas.length} registros que ya no vienen en este Excel`;
      }
    } else {
      wrapBajas.classList.add('hidden');
    }
  }

  const alertasBox = document.getElementById('prevAlertasBox');
  const alertasLista = document.getElementById('prevAlertasLista');
  if (p.alertas.length > 0) {
    alertasBox.classList.remove('hidden');
    alertasLista.innerHTML = p.alertas.map(a => {
      const icon = a.tipo === 'error' ? '⛔' : (a.tipo === 'info' ? 'ℹ️' : '⚠️');
      return `<div class="flex items-start gap-1.5"><span>${icon}</span><span>${escHtmlInq(a.texto)}</span></div>`;
    }).join('');
  } else {
    alertasBox.classList.add('hidden');
    alertasLista.innerHTML = '';
  }

  const detLista = document.getElementById('prevDetallesLista');
  const bloques = [];
  p.nuevos.slice(0, 60).forEach(r => {
    bloques.push(`
      <div class="px-3 py-2 flex items-center justify-between gap-2 bg-emerald-50/40">
        <div class="min-w-0">
          <span class="text-[10px] font-black text-emerald-700 mr-1.5">NUEVO</span>
          <span class="font-bold text-slate-800">${escHtmlInq(r.numero_orden)} · ${escHtmlInq(r.codigo_casa)}</span>
          <span class="text-slate-600 ml-1">${escHtmlInq(r.nombre_completo)}</span>
        </div>
        <span class="text-[10px] font-bold text-slate-500 shrink-0">${escHtmlInq(r.ingreso_autorizado || '—')}</span>
      </div>
    `);
  });
  p.modificados.slice(0, 60).forEach(r => {
    bloques.push(`
      <div class="px-3 py-2 flex items-center justify-between gap-2 bg-blue-50/40">
        <div class="min-w-0">
          <span class="text-[10px] font-black text-blue-700 mr-1.5">CAMBIO</span>
          <span class="font-bold text-slate-800">${escHtmlInq(r.numero_orden)} · ${escHtmlInq(r.codigo_casa)}</span>
          <span class="text-slate-600 ml-1">${escHtmlInq(r.nombre_completo)}</span>
          <div class="text-[10px] font-bold text-indigo-700 mt-0.5">${escHtmlInq(r.cambio_reciente)}</div>
        </div>
      </div>
    `);
  });
  p.bajas.slice(0, 40).forEach(r => {
    bloques.push(`
      <div class="px-3 py-2 flex items-center justify-between gap-2 bg-amber-50/40">
        <div class="min-w-0">
          <span class="text-[10px] font-black text-amber-700 mr-1.5">BAJA</span>
          <span class="font-bold text-slate-800">${escHtmlInq(r.numero_orden)} · ${escHtmlInq(r.codigo_casa)}</span>
          <span class="text-slate-600 ml-1">${escHtmlInq(r.nombre_completo)}</span>
        </div>
      </div>
    `);
  });

  if (bloques.length === 0) {
    detLista.innerHTML = `<div class="px-3 py-5 text-center text-slate-400 font-medium">No hay cambios respecto al padrón actual. Solo se actualizará la fecha/hora del Excel.</div>`;
  } else {
    detLista.innerHTML = bloques.join('');
  }

  document.getElementById('btnConfirmarImportInquilinos').disabled = (p.meta.totalValidos === 0);
  document.getElementById('modalPreviewExcelInquilinos').classList.remove('hidden');
}

function cerrarModalPreviewExcel() {
  document.getElementById('modalPreviewExcelInquilinos').classList.add('hidden');
  pendingImportInquilinos = null;
}

async function aplicarImportacionInquilinos() {
  const p = pendingImportInquilinos;
  if (!p) return;

  const btn = document.getElementById('btnConfirmarImportInquilinos');
  const desactivarAusentes = document.getElementById('chkDesactivarAusentes')?.checked ?? true;

  btn.disabled = true;
  btn.textContent = 'Importando...';

  try {
    // 1. Upsert nuevos y modificados en lotes de 200
    const aSubir = [...p.nuevos, ...p.modificados];
    const chunk = 200;
    for (let i = 0; i < aSubir.length; i += chunk) {
      const lote = aSubir.slice(i, i + chunk);
      const { error } = await supabaseClient
        .from('inquilinos_temporada')
        .upsert(lote, { onConflict: 'clave_unica' });
      if (error) {
        alert('Error importando lote: ' + error.message);
        return;
      }
    }

    // 2. Limpiar flags antiguos de filas sin cambio (solo si venían de una carga previa)
    const idsLimpiar = p.sinCambio.filter(x => x.necesitaLimpiarFlag).map(x => x.prev.id);
    if (idsLimpiar.length > 0) {
      await supabaseClient
        .from('inquilinos_temporada')
        .update({ es_nuevo: false, cambio_reciente: null })
        .in('id', idsLimpiar);
    }

    // 3. Baja lógica a los que ya no aparecen en el Excel
    if (desactivarAusentes && p.bajas.length > 0) {
      const idsBaja = p.bajas.map(b => b.id);
      const { error: errBaja } = await supabaseClient
        .from('inquilinos_temporada')
        .update({
          activo: false,
          es_nuevo: false,
          cambio_reciente: 'No apareció en último Excel',
          origen_ultimo_cambio: 'EXCEL'
        })
        .in('id', idsBaja);
      if (errBaja) {
        console.error('Error marcando bajas:', errBaja);
      }
    }

    // 4. Actualizar metadata del padrón
    const totalActivos = p.meta.totalValidos + (desactivarAusentes ? 0 : p.bajas.length);
    const { error: metaErr } = await supabaseClient
      .from('inquilinos_meta')
      .upsert({
        temporada: TEMPORADA_INQUILINOS_ACTUAL,
        titulo: 'VERANO 2027',
        fecha_excel: p.meta.fechaExcel || new Date().toLocaleDateString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: 'short' }),
        hora_excel: p.meta.horaExcel || new Date().toLocaleTimeString('es-PE', { timeZone: 'America/Lima', hour: 'numeric', minute: '2-digit', hour12: true }),
        ultima_fuente: 'EXCEL',
        total_registros: totalActivos
      }, { onConflict: 'temporada' });

    if (metaErr) {
      console.error('Error actualizando meta:', metaErr);
    }

    cerrarModalPreviewExcel();
    await cargarDatosInquilinos(true);
    alert(`Importación completada: ${p.nuevos.length} nuevos, ${p.modificados.length} modificados${desactivarAusentes ? `, ${p.bajas.length} dados de baja` : ''}.`);
  } catch (err) {
    console.error('Excepción aplicando importación:', err);
    alert('Error inesperado al importar: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Confirmar e importar';
  }
}

// =========================================================================
// MODAL: EDICIÓN / ALTA RÁPIDA (WHATSAPP O MANUAL)
// =========================================================================
function abrirModalInquilino(idExistente = null) {
  idInquilinoEdicion = idExistente;
  const titulo = document.getElementById('modalInqTitulo');
  const inpOrden = document.getElementById('inqInputOrden');
  const inpCasa = document.getElementById('inqInputCasa');
  const inpOrigen = document.getElementById('inqInputOrigen');
  const inpNombre = document.getElementById('inqInputNombre');
  const inpIng = document.getElementById('inqInputIngreso');
  const inpSal = document.getElementById('inqInputSalida');
  const inpExp = document.getElementById('inqInputExpediente');
  const inpAut = document.getElementById('inqInputAutorizado');
  const inpObs = document.getElementById('inqInputObservacion');
  const btnToggle = document.getElementById('btnToggleActivoInquilino');
  const btnDel = document.getElementById('btnEliminarInquilino');

  if (idExistente) {
    const rec = inquilinosCache.find(r => r.id === idExistente);
    if (!rec) return;
    if (titulo) titulo.textContent = `Editar registro — Orden ${rec.numero_orden}`;
    inpOrden.value = rec.numero_orden || '';
    inpCasa.value = rec.codigo_casa || '';
    inpOrigen.value = 'WHATSAPP';
    inpNombre.value = rec.nombre_completo || '';
    inpIng.value = rec.ingreso_programado ? String(rec.ingreso_programado).slice(0, 10) : '';
    inpSal.value = rec.salida_programada ? String(rec.salida_programada).slice(0, 10) : '';
    inpExp.value = rec.expediente_aprobado || '';
    inpAut.value = rec.ingreso_autorizado || '';
    inpObs.value = rec.observacion || '';
    if (btnToggle) {
      btnToggle.classList.remove('hidden');
      if (rec.activo === false) {
        btnToggle.textContent = 'Reactivar';
        btnToggle.className = 'px-3.5 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-xs transition-all';
      } else {
        btnToggle.textContent = 'Dar de baja';
        btnToggle.className = 'px-3.5 py-2.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-xs transition-all';
      }
    }
    btnDel.classList.remove('hidden');
  } else {
    if (titulo) titulo.textContent = 'Nuevo Inquilino / Invitado';
    inpOrden.value = '';
    inpCasa.value = '';
    inpOrigen.value = 'WHATSAPP';
    inpNombre.value = '';
    inpIng.value = obtenerFechaHoyLimaISO();
    inpSal.value = '';
    inpExp.value = 'OK';
    inpAut.value = 'OK';
    inpObs.value = '';
    if (btnToggle) btnToggle.classList.add('hidden');
    btnDel.classList.add('hidden');
  }

  actualizarHintPropietarioModalInq();
  document.getElementById('modalInquilinoEdicion').classList.remove('hidden');
}

function cerrarModalInquilino() {
  document.getElementById('modalInquilinoEdicion').classList.add('hidden');
  idInquilinoEdicion = null;
}

function actualizarHintPropietarioModalInq() {
  const hint = document.getElementById('inqHintPropietario');
  const cod = normalizarCodigoCasaInq(document.getElementById('inqInputCasa')?.value);
  if (!hint) return;
  if (!cod) {
    hint.classList.add('hidden');
    return;
  }
  const info = mapaCasasDirectorioInq[cod];
  hint.classList.remove('hidden');
  if (info) {
    hint.className = 'text-[11px] font-semibold px-3 py-2 rounded-xl bg-blue-50/70 border border-blue-100 text-blue-800';
    hint.textContent = `Propietario (Directorio): ${info.propietario || 'Sin titular registrado'}${info.ubicacion ? ' · ' + info.ubicacion : ''}`;
  } else {
    hint.className = 'text-[11px] font-semibold px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700';
    hint.textContent = `El código "${cod}" no existe en Directorio.`;
  }
}

async function guardarInquilinoModal() {
  const orden = normalizarOrdenInq(document.getElementById('inqInputOrden').value);
  const codigoCasa = normalizarCodigoCasaInq(document.getElementById('inqInputCasa').value);
  const origen = document.getElementById('inqInputOrigen').value || 'WHATSAPP';
  const nombre = document.getElementById('inqInputNombre').value.trim().toUpperCase();
  const ingreso = document.getElementById('inqInputIngreso').value || null;
  const salida = document.getElementById('inqInputSalida').value || null;
  const exp = normalizarEstadoInq(document.getElementById('inqInputExpediente').value) || null;
  const aut = normalizarEstadoInq(document.getElementById('inqInputAutorizado').value) || null;
  const obs = document.getElementById('inqInputObservacion').value.trim() || null;
  const btn = document.getElementById('btnGuardarInquilino');

  if (!orden || !codigoCasa || !nombre) {
    alert('N° Orden, Casa/CONDO y Apellidos y Nombres son obligatorios.');
    return;
  }
  if (!mapaCasasDirectorioInq[codigoCasa]) {
    alert(`El código "${codigoCasa}" no existe en Directorio. Créalo primero en Directorio o corrige el código.`);
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Guardando...';

  try {
    const prevRec = idInquilinoEdicion ? inquilinosCache.find(r => r.id === idInquilinoEdicion) : null;
    let claveUnica = prevRec?.clave_unica || null;
    if (!claveUnica || (prevRec && normalizarOrdenInq(prevRec.numero_orden) !== orden)) {
      const prefijo = `${TEMPORADA_INQUILINOS_ACTUAL}|${orden}|`;
      const usados = new Set(
        inquilinosCache
          .filter(r => r.id !== idInquilinoEdicion && (r.clave_unica || '').startsWith(prefijo))
          .map(r => parseInt((r.clave_unica || '').split('|')[2], 10))
          .filter(n => !isNaN(n))
      );
      let nextIdx = 1;
      while (usados.has(nextIdx)) nextIdx++;
      claveUnica = `${prefijo}${nextIdx}`;
    }

    const payload = {
      temporada: TEMPORADA_INQUILINOS_ACTUAL,
      clave_unica: claveUnica,
      numero_orden: orden,
      codigo_casa: codigoCasa,
      nombre_completo: nombre,
      ingreso_programado: ingreso,
      salida_programada: salida,
      expediente_aprobado: exp,
      ingreso_autorizado: aut,
      observacion: obs,
      activo: prevRec ? (prevRec.activo !== false) : true,
      origen_ultimo_cambio: origen,
      es_nuevo: !idInquilinoEdicion,
      cambio_reciente: idInquilinoEdicion ? `Editado (${origen})` : `Alta (${origen})`
    };

    if (idInquilinoEdicion) {
      const { error } = await supabaseClient
        .from('inquilinos_temporada')
        .update(payload)
        .eq('id', idInquilinoEdicion);
      if (error) {
        alert('Error actualizando registro: ' + error.message);
        return;
      }
    } else {
      const { error } = await supabaseClient
        .from('inquilinos_temporada')
        .insert([payload]);
      if (error) {
        alert('Error creando registro: ' + error.message);
        return;
      }
    }

    // Registrar ajuste manual SIN pisar fecha_excel / hora_excel oficiales de Lima
    if (origen === 'WHATSAPP') {
      await supabaseClient
        .from('inquilinos_meta')
        .update({ ultima_fuente: 'WHATSAPP' })
        .eq('temporada', TEMPORADA_INQUILINOS_ACTUAL);
    }

    cerrarModalInquilino();
    await cargarDatosInquilinos(true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Guardar';
  }
}

async function toggleActivoInquilino() {
  if (!idInquilinoEdicion) return;
  const rec = inquilinosCache.find(r => r.id === idInquilinoEdicion);
  if (!rec) return;

  const darDeBaja = (rec.activo !== false);
  const desc = `${rec.numero_orden} · ${rec.codigo_casa} (${rec.nombre_completo})`;
  if (darDeBaja && !confirm(`¿Dar de baja a ${desc}? Se ocultará de la lista principal y pasará a "De baja".`)) {
    return;
  }

  const { error } = await supabaseClient
    .from('inquilinos_temporada')
    .update({
      activo: !darDeBaja,
      origen_ultimo_cambio: 'WHATSAPP',
      cambio_reciente: darDeBaja ? 'Baja manual' : 'Reactivado'
    })
    .eq('id', idInquilinoEdicion);

  if (error) {
    alert('Error cambiando estado: ' + error.message);
    return;
  }

  await supabaseClient
    .from('inquilinos_meta')
    .update({ ultima_fuente: 'WHATSAPP' })
    .eq('temporada', TEMPORADA_INQUILINOS_ACTUAL);

  cerrarModalInquilino();
  await cargarDatosInquilinos(true);
}

async function eliminarInquilino() {
  if (!idInquilinoEdicion) return;
  const rec = inquilinosCache.find(r => r.id === idInquilinoEdicion);
  const desc = rec ? `${rec.numero_orden} · ${rec.codigo_casa} (${rec.nombre_completo})` : idInquilinoEdicion;
  if (!confirm(`¿Eliminar definitivamente el registro ${desc}? (Si prefieres conservarlo, desmarca "Registro activo" y guarda.)`)) {
    return;
  }

  const { error } = await supabaseClient
    .from('inquilinos_temporada')
    .delete()
    .eq('id', idInquilinoEdicion);

  if (error) {
    alert('Error al eliminar registro: ' + error.message);
    return;
  }

  cerrarModalInquilino();
  await cargarDatosInquilinos(true);
}



