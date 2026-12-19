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

  const navBtns = {
    inicio: document.getElementById('navBtnInicio'),
    estadisticas: document.getElementById('navBtnEstadisticas'),
    directorio: document.getElementById('navBtnDirectorio'),
    celestes: document.getElementById('navBtnCelestes'),
    verdes: document.getElementById('navBtnVerdes')
  };

  const claseActiva = "flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-extrabold transition-all bg-blue-600 text-white shadow-sm shadow-blue-600/20 w-full text-left whitespace-nowrap";
  const claseInactiva = "flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all text-slate-600 hover:bg-slate-100 hover:text-slate-900 w-full text-left whitespace-nowrap";

  [vistaIni, vistaEst, vistaDir, vistaFoto].forEach(v => {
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



