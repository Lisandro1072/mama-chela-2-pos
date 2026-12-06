import { useEffect, useMemo, useState, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import type { Producto } from '../types/database'
import { sincronizarStockSucursalYTotal } from '../lib/posSync'
import {
  LayoutDashboard,
  Receipt,
  Wallet,
  FileSpreadsheet,
  ArrowLeftRight,
  Banknote,
  QrCode,
  HandCoins,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Download,
  RefreshCw,
  Eye,
  Ban,
  X,
  Calendar,
  Printer,
} from 'lucide-react'

export type SeccionAdmin = 'escritorio' | 'ventas' | 'cajas' | 'transferencias' | 'reportes'

interface Sucursal {
  id: string
  nombre: string
}

interface InventarioRow {
  sucursal_id: string
  producto_id: string
  stock_actual: number
  stock_minimo: number
}

interface VentaRegistro {
  id: string
  sucursal_id: string | null
  caja_id: string | null
  total: number
  metodo_pago: 'efectivo' | 'qr' | 'mixto' | 'prestamo'
  monto_efectivo: number
  monto_qr: number
  monto_prestamo: number
  cliente_prestamo: string | null
  estado_pago: string
  anulada?: boolean
  motivo_anulacion?: string | null
  anulada_en?: string | null
  creado_en: string
}

interface VentaDetalleItem {
  id: string
  venta_id: string
  producto_id: string
  cantidad: number
  precio_unitario: number
  subtotal: number
}

interface CajaRegistro {
  id: string
  sucursal_id: string | null
  monto_inicial: number
  monto_cierre_declarado: number | null
  estado: 'abierta' | 'cerrada'
  abierta_en: string
  cerrada_en: string | null
}

interface TransferenciaRegistro {
  id: string
  sucursal_origen_id: string
  sucursal_destino_id: string
  producto_id: string
  cantidad: number
  nota: string | null
  creado_en: string
}

interface AdminPanelViewProps {
  seccion: SeccionAdmin
  onCambiarSeccion: (sec: SeccionAdmin) => void
  sucursalId: string | null
  todasLasSedes: boolean
  onCambiarAlcanceSedes: (todas: boolean) => void
}

function formatoFechaCorta(iso: string) {
  const d = new Date(iso)
  return d.toLocaleString('es-BO', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function claveDia(iso: string) {
  const d = new Date(iso)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function hoyIsoDate() {
  return claveDia(new Date().toISOString())
}

export function AdminPanelView({
  seccion,
  onCambiarSeccion,
  sucursalId,
  todasLasSedes,
  onCambiarAlcanceSedes,
}: AdminPanelViewProps) {
  const [cargando, setCargando] = useState(true)
  const [sucursales, setSucursales] = useState<Sucursal[]>([])
  const [ventas, setVentas] = useState<VentaRegistro[]>([])
  const [cajas, setCajas] = useState<CajaRegistro[]>([])
  const [productos, setProductos] = useState<Producto[]>([])
  const [inventarios, setInventarios] = useState<InventarioRow[]>([])
  const [transferencias, setTransferencias] = useState<TransferenciaRegistro[]>([])

  const [filtroMetodo, setFiltroMetodo] = useState<string>('todos')
  const [fechaDesde, setFechaDesde] = useState<string>(() => {
    const d = new Date()
    d.setDate(1)
    return claveDia(d.toISOString())
  })
  const [fechaHasta, setFechaHasta] = useState<string>(() => hoyIsoDate())

  const [aviso, setAviso] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Modal detalle de venta
  const [ventaDetalleModal, setVentaDetalleModal] = useState<VentaRegistro | null>(null)
  const [detallesVenta, setDetallesVenta] = useState<VentaDetalleItem[]>([])
  const [cargandoDetalles, setCargandoDetalles] = useState(false)

  // Modal anular venta
  const [ventaAnularModal, setVentaAnularModal] = useState<VentaRegistro | null>(null)
  const [motivoAnulacion, setMotivoAnulacion] = useState('')
  const [anulando, setAnulando] = useState(false)

  // Formulario transferencia de stock
  const [origenId, setOrigenId] = useState('')
  const [destinoId, setDestinoId] = useState('')
  const [productoTransfId, setProductoTransfId] = useState('')
  const [cantidadTransf, setCantidadTransf] = useState('')
  const [notaTransf, setNotaTransf] = useState('')
  const [transfiriendo, setTransfiriendo] = useState(false)

  const cargarDatos = useCallback(async () => {
    setCargando(true)
    const [
      { data: sucs },
      { data: vts },
      { data: cjs },
      { data: prods },
      { data: invs },
      { data: transfs },
    ] = await Promise.all([
      supabase.from('sucursales').select('id, nombre').eq('activa', true).order('creado_en'),
      supabase.from('ventas').select('*').order('creado_en', { ascending: false }).limit(1000),
      supabase.from('cajas').select('*').order('abierta_en', { ascending: false }).limit(300),
      supabase.from('productos').select('*').eq('activo', true).order('nombre'),
      supabase.from('inventario_sucursales').select('*'),
      supabase
        .from('transferencias_stock')
        .select('*')
        .order('creado_en', { ascending: false })
        .limit(200),
    ])

    const listaSucs = (sucs as Sucursal[]) ?? []
    setSucursales(listaSucs)
    setVentas((vts as VentaRegistro[]) ?? [])
    setCajas((cjs as CajaRegistro[]) ?? [])
    const listaProds = (prods as Producto[]) ?? []
    setProductos(listaProds)
    setInventarios((invs as InventarioRow[]) ?? [])
    setTransferencias((transfs as TransferenciaRegistro[]) ?? [])

    if (!origenId && listaSucs.length > 0) {
      setOrigenId(sucursalId || listaSucs[0].id)
    }
    if (!destinoId && listaSucs.length > 1) {
      const otra = listaSucs.find((s) => s.id !== (sucursalId || listaSucs[0].id))
      if (otra) setDestinoId(otra.id)
    }
    if (!productoTransfId && listaProds.length > 0) {
      setProductoTransfId(listaProds[0].id)
    }

    setCargando(false)
  }, [origenId, destinoId, productoTransfId, sucursalId])

  useEffect(() => {
    cargarDatos()
  }, [cargarDatos])

  const nombreSucursal = useCallback(
    (id: string | null) => {
      if (!id) return 'General'
      return sucursales.find((s) => s.id === id)?.nombre ?? 'Sucursal'
    },
    [sucursales]
  )

  const nombreProducto = useCallback(
    (id: string) => productos.find((p) => p.id === id)?.nombre ?? 'Producto eliminado',
    [productos]
  )

  const dentroDeRango = useCallback(
    (iso: string) => {
      const dia = claveDia(iso)
      if (fechaDesde && dia < fechaDesde) return false
      if (fechaHasta && dia > fechaHasta) return false
      return true
    },
    [fechaDesde, fechaHasta]
  )

  const ventasFiltradas = useMemo(() => {
    return ventas.filter((v) => {
      if (!todasLasSedes && sucursalId && v.sucursal_id !== sucursalId) return false
      if (!dentroDeRango(v.creado_en)) return false
      return true
    })
  }, [ventas, todasLasSedes, sucursalId, dentroDeRango])

  const cajasFiltradas = useMemo(() => {
    return cajas.filter((c) => {
      if (!todasLasSedes && sucursalId && c.sucursal_id !== sucursalId) return false
      if (!dentroDeRango(c.abierta_en)) return false
      return true
    })
  }, [cajas, todasLasSedes, sucursalId, dentroDeRango])

  const kpis = useMemo(() => {
    const hoyKey = hoyIsoDate()
    let ventasHoy = 0
    let cantidadVentasHoy = 0
    let ventasPeriodo = 0
    let efectivoTotal = 0
    let qrTotal = 0
    let prestamosPendientes = 0

    for (const v of ventas) {
      if (v.anulada) continue
      if (!todasLasSedes && sucursalId && v.sucursal_id !== sucursalId) continue
      const total = Number(v.total) || 0

      if (claveDia(v.creado_en) === hoyKey) {
        ventasHoy += total
        cantidadVentasHoy++
      }

      if (dentroDeRango(v.creado_en)) {
        ventasPeriodo += total
        efectivoTotal += Number(v.monto_efectivo) || 0
        qrTotal += Number(v.monto_qr) || 0
      }

      if (v.metodo_pago === 'prestamo' && v.estado_pago !== 'pagado') {
        prestamosPendientes += Number(v.monto_prestamo) || total
      }
    }

    const stockPorProd: Record<string, number> = {}
    for (const row of inventarios) {
      if (!todasLasSedes && sucursalId && row.sucursal_id !== sucursalId) continue
      stockPorProd[row.producto_id] =
        (stockPorProd[row.producto_id] || 0) + (Number(row.stock_actual) || 0)
    }

    let bajoStockCount = 0
    let porVencerCount = 0
    const limiteDias = new Date()
    limiteDias.setDate(limiteDias.getDate() + 15)

    for (const p of productos) {
      const st = stockPorProd[p.id] ?? Number(p.stock_actual) ?? 0
      const min = Number(p.stock_minimo) || 2
      if (st <= min) bajoStockCount++

      if (p.fecha_vencimiento) {
        const fv = new Date(p.fecha_vencimiento + 'T00:00:00')
        if (fv <= limiteDias) porVencerCount++
      }
    }

    return {
      ventasHoy,
      cantidadVentasHoy,
      ventasPeriodo,
      efectivoTotal,
      qrTotal,
      prestamosPendientes,
      bajoStockCount,
      porVencerCount,
    }
  }, [ventas, inventarios, productos, todasLasSedes, sucursalId, dentroDeRango])

  const resumenPorDia = useMemo(() => {
    const mapa: Record<
      string,
      { dia: string; ventas: number; total: number; efectivo: number; qr: number; prestamo: number }
    > = {}

    for (const v of ventasFiltradas) {
      if (v.anulada) continue
      const d = claveDia(v.creado_en)
      if (!mapa[d]) {
        mapa[d] = { dia: d, ventas: 0, total: 0, efectivo: 0, qr: 0, prestamo: 0 }
      }
      mapa[d].ventas += 1
      mapa[d].total += Number(v.total) || 0
      mapa[d].efectivo += Number(v.monto_efectivo) || 0
      mapa[d].qr += Number(v.monto_qr) || 0
      mapa[d].prestamo += Number(v.monto_prestamo) || 0
    }

    return Object.values(mapa).sort((a, b) => (a.dia < b.dia ? 1 : -1))
  }, [ventasFiltradas])

  const abrirDetalleVenta = async (venta: VentaRegistro) => {
    setVentaDetalleModal(venta)
    setDetallesVenta([])
    setCargandoDetalles(true)

    const { data } = await supabase
      .from('venta_detalles')
      .select('*')
      .eq('venta_id', venta.id)

    setDetallesVenta((data as VentaDetalleItem[]) ?? [])
    setCargandoDetalles(false)
  }

  const confirmarAnulacionVenta = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!ventaAnularModal) return
    setAnulando(true)
    setErrorMsg(null)

    const { data: userData } = await supabase.auth.getUser()
    const userId = userData.user?.id ?? null

    const { data: items } = await supabase
      .from('venta_detalles')
      .select('*')
      .eq('venta_id', ventaAnularModal.id)

    const { error: errAnular } = await supabase
      .from('ventas')
      .update({
        anulada: true,
        estado_pago: 'anulada',
        motivo_anulacion: motivoAnulacion.trim() || 'Anulada por administrador',
        anulada_en: new Date().toISOString(),
      })
      .eq('id', ventaAnularModal.id)

    if (errAnular) {
      setAnulando(false)
      setErrorMsg('No se pudo anular la venta: ' + errAnular.message)
      return
    }

    const sucVenta = ventaAnularModal.sucursal_id || sucursalId || sucursales[0]?.id || null
    for (const det of (items as VentaDetalleItem[]) ?? []) {
      const cantDevolver = Number(det.cantidad) || 0
      if (cantDevolver <= 0) continue

      const invActual = inventarios.find(
        (i) => i.producto_id === det.producto_id && i.sucursal_id === sucVenta
      )
      const stockAnt = invActual
        ? Number(invActual.stock_actual)
        : Number(productos.find((p) => p.id === det.producto_id)?.stock_actual ?? 0)
      const stockNuevo = stockAnt + cantDevolver

      await sincronizarStockSucursalYTotal({
        productoId: det.producto_id,
        sucursalId: sucVenta,
        nuevoStockSucursal: stockNuevo,
        stockMinimoSucursal: invActual ? Number(invActual.stock_minimo) : 2,
      })

      await supabase.from('movimientos_stock').insert({
        producto_id: det.producto_id,
        sucursal_id: sucVenta,
        usuario_id: userId,
        tipo: 'entrada_ajuste',
        cantidad: cantDevolver,
        stock_anterior: stockAnt,
        stock_nuevo: stockNuevo,
        motivo: `Anulación venta #${ventaAnularModal.id.slice(0, 6)}`,
      })
    }

    setAnulando(false)
    setVentaAnularModal(null)
    setMotivoAnulacion('')
    setAviso('Venta anulada y stock sincronizado en sucursal y total.')
    await cargarDatos()
  }

  const marcarPrestamoPagado = async (venta: VentaRegistro) => {
    const { error } = await supabase
      .from('ventas')
      .update({
        estado_pago: 'pagado',
        monto_efectivo: Number(venta.monto_efectivo) + Number(venta.total),
        monto_prestamo: 0,
      })
      .eq('id', venta.id)

    if (!error) {
      setAviso(`Préstamo de ${venta.cliente_prestamo || 'cliente'} marcado como cobrado.`)
      await cargarDatos()
    }
  }

  const stockEnOrigen = useMemo(() => {
    if (!origenId || !productoTransfId) return 0
    const fila = inventarios.find(
      (i) => i.sucursal_id === origenId && i.producto_id === productoTransfId
    )
    return fila ? Number(fila.stock_actual) : 0
  }, [inventarios, origenId, productoTransfId])

  const mismaSucursalTransf = Boolean(origenId && destinoId && origenId === destinoId)
  const excedeStockTransf = (Number(cantidadTransf) || 0) > stockEnOrigen

  const ejecutarTransferencia = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    setAviso(null)

    const cant = Number(cantidadTransf)
    if (!origenId || !destinoId || !productoTransfId) {
      setErrorMsg('Selecciona sucursal de origen, destino y producto.')
      return
    }
    if (origenId === destinoId) {
      setErrorMsg('Bloqueado: la sucursal de origen y destino no pueden ser la misma.')
      return
    }
    if (!cant || cant <= 0) {
      setErrorMsg('Ingresa una cantidad válida mayor a 0.')
      return
    }
    if (cant > stockEnOrigen) {
      setErrorMsg(`Bloqueado: stock insuficiente en origen (disponible: ${stockEnOrigen}).`)
      return
    }

    setTransfiriendo(true)
    const { data: userData } = await supabase.auth.getUser()
    const userId = userData.user?.id ?? null

    const filaOrigen = inventarios.find(
      (i) => i.sucursal_id === origenId && i.producto_id === productoTransfId
    )
    const filaDestino = inventarios.find(
      (i) => i.sucursal_id === destinoId && i.producto_id === productoTransfId
    )

    const nuevoStockOrigen = Math.max(0, stockEnOrigen - cant)
    const stockDestinoAnt = filaDestino ? Number(filaDestino.stock_actual) : 0
    const nuevoStockDestino = stockDestinoAnt + cant

    await sincronizarStockSucursalYTotal({
      productoId: productoTransfId,
      sucursalId: origenId,
      nuevoStockSucursal: nuevoStockOrigen,
      stockMinimoSucursal: filaOrigen ? Number(filaOrigen.stock_minimo) : 2,
    })

    await sincronizarStockSucursalYTotal({
      productoId: productoTransfId,
      sucursalId: destinoId,
      nuevoStockSucursal: nuevoStockDestino,
      stockMinimoSucursal: filaDestino ? Number(filaDestino.stock_minimo) : 2,
    })

    await supabase.from('transferencias_stock').insert({
      sucursal_origen_id: origenId,
      sucursal_destino_id: destinoId,
      producto_id: productoTransfId,
      cantidad: cant,
      nota: notaTransf.trim() || null,
      usuario_id: userId,
    })

    await supabase.from('movimientos_stock').insert([
      {
        producto_id: productoTransfId,
        sucursal_id: origenId,
        usuario_id: userId,
        tipo: 'salida_ajuste',
        cantidad: cant,
        stock_anterior: stockEnOrigen,
        stock_nuevo: nuevoStockOrigen,
        motivo: `Transferencia enviada a ${nombreSucursal(destinoId)}`,
      },
      {
        producto_id: productoTransfId,
        sucursal_id: destinoId,
        usuario_id: userId,
        tipo: 'entrada_compra',
        cantidad: cant,
        stock_anterior: stockDestinoAnt,
        stock_nuevo: nuevoStockDestino,
        motivo: `Transferencia recibida de ${nombreSucursal(origenId)}`,
      },
    ])

    setTransfiriendo(false)
    setCantidadTransf('')
    setNotaTransf('')
    setAviso(
      `Transferencia completada: ${cant} unidades de "${nombreProducto(productoTransfId)}" hacia ${nombreSucursal(destinoId)}.`
    )
    await cargarDatos()
  }

  const aplicarAtajoFecha = (tipo: 'hoy' | '7dias' | 'mes' | 'todo') => {
    const hoy = new Date()
    const hoyStr = claveDia(hoy.toISOString())
    if (tipo === 'hoy') {
      setFechaDesde(hoyStr)
      setFechaHasta(hoyStr)
    } else if (tipo === '7dias') {
      const d = new Date()
      d.setDate(d.getDate() - 6)
      setFechaDesde(claveDia(d.toISOString()))
      setFechaHasta(hoyStr)
    } else if (tipo === 'mes') {
      const d = new Date(hoy.getFullYear(), hoy.getMonth(), 1)
      setFechaDesde(claveDia(d.toISOString()))
      setFechaHasta(hoyStr)
    } else {
      setFechaDesde('')
      setFechaHasta('')
    }
  }

  const exportarCsv = (tipo: 'ventas' | 'dias' | 'stock') => {
    let csv = ''
    let nombreArchivo = ''
    const sufijoRango = `${fechaDesde || 'inicio'}_a_${fechaHasta || 'hoy'}`

    if (tipo === 'ventas') {
      csv = 'Fecha,Sucursal,Metodo,Cliente Prestamo,Estado,Anulada,Total Bs\n'
      for (const v of ventasFiltradas) {
        csv += `"${formatoFechaCorta(v.creado_en)}","${nombreSucursal(v.sucursal_id)}","${v.metodo_pago}","${v.cliente_prestamo ?? ''}","${v.estado_pago}","${v.anulada ? 'SI' : 'NO'}",${Number(v.total).toFixed(2)}\n`
      }
      nombreArchivo = `ventas_${sufijoRango}.csv`
    } else if (tipo === 'dias') {
      csv = 'Dia,Cantidad Ventas,Efectivo Bs,QR Bs,Prestamo Bs,Total Dia Bs\n'
      for (const r of resumenPorDia) {
        csv += `"${r.dia}",${r.ventas},${r.efectivo.toFixed(2)},${r.qr.toFixed(2)},${r.prestamo.toFixed(2)},${r.total.toFixed(2)}\n`
      }
      nombreArchivo = `cierre_diario_${sufijoRango}.csv`
    } else {
      csv = 'Producto,Codigo,Stock Total,Precio Venta Bs\n'
      const totales: Record<string, number> = {}
      for (const row of inventarios) {
        totales[row.producto_id] = (totales[row.producto_id] || 0) + (Number(row.stock_actual) || 0)
      }
      for (const p of productos) {
        const st = totales[p.id] ?? Number(p.stock_actual) ?? 0
        csv += `"${p.nombre.replace(/"/g, '""')}","${p.codigo_barras ?? ''}",${st},${Number(p.precio_venta).toFixed(2)}\n`
      }
      nombreArchivo = `stock_centralizado_${hoyIsoDate()}.csv`
    }

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = nombreArchivo
    a.click()
    URL.revokeObjectURL(url)
    setAviso(`Reporte "${nombreArchivo}" descargado.`)
  }

  const ventasTabla = useMemo(() => {
    if (filtroMetodo === 'todos') return ventasFiltradas
    if (filtroMetodo === 'anuladas') return ventasFiltradas.filter((v) => v.anulada)
    return ventasFiltradas.filter((v) => !v.anulada && v.metodo_pago === filtroMetodo)
  }, [ventasFiltradas, filtroMetodo])

  const maxDiaTotal = useMemo(() => {
    const ultimos7 = resumenPorDia.slice(0, 7)
    return Math.max(1, ...ultimos7.map((d) => d.total))
  }, [resumenPorDia])

  return (
    <div className="space-y-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'escritorio', label: 'Escritorio', icon: LayoutDashboard },
            { id: 'ventas', label: 'Ventas', icon: Receipt },
            { id: 'cajas', label: 'Cajas y Días', icon: Wallet },
            { id: 'transferencias', label: 'Transferencias', icon: ArrowLeftRight },
            { id: 'reportes', label: 'Reportes', icon: FileSpreadsheet },
          ].map((tab) => {
            const Icon = tab.icon
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onCambiarSeccion(tab.id as SeccionAdmin)}
                className={`px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition ${
                  seccion === tab.id
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-950 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            )
          })}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => onCambiarAlcanceSedes(!todasLasSedes)}
            className={`px-3 py-2 rounded-xl border font-semibold transition ${
              todasLasSedes
                ? 'bg-indigo-500/20 border-indigo-500 text-indigo-300'
                : 'bg-slate-950 border-slate-700 text-slate-300'
            }`}
          >
            {todasLasSedes ? 'Todas las sedes' : 'Solo sucursal activa'}
          </button>

          <button
            type="button"
            onClick={cargarDatos}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200"
            title="Actualizar datos"
          >
            <RefreshCw className={`w-4 h-4 ${cargando ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Barra global de filtro por fecha o rango de fechas */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-300">
            <Calendar className="w-4 h-4 text-emerald-400" />
            Rango de fechas:
          </span>

          <div className="flex items-center gap-1.5">
            <span className="text-slate-400">Desde</span>
            <input
              type="date"
              value={fechaDesde}
              onChange={(e) => setFechaDesde(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-slate-100 outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-slate-400">Hasta</span>
            <input
              type="date"
              value={fechaHasta}
              onChange={(e) => setFechaHasta(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-slate-100 outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => aplicarAtajoFecha('hoy')}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
          >
            Hoy
          </button>
          <button
            type="button"
            onClick={() => aplicarAtajoFecha('7dias')}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
          >
            7 días
          </button>
          <button
            type="button"
            onClick={() => aplicarAtajoFecha('mes')}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
          >
            Este mes
          </button>
          <button
            type="button"
            onClick={() => aplicarAtajoFecha('todo')}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
          >
            Todo
          </button>
        </div>
      </div>

      {aviso && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-sm flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {aviso}
          </span>
          <button onClick={() => setAviso(null)} className="text-xs underline">
            Cerrar
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300 text-sm flex items-center justify-between">
          <span>{errorMsg}</span>
          <button onClick={() => setErrorMsg(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {seccion === 'escritorio' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-400">Ventas hoy ({kpis.cantidadVentasHoy})</p>
              <p className="text-2xl font-extrabold text-emerald-400 mt-1">
                Bs {kpis.ventasHoy.toFixed(2)}
              </p>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-400">Ventas en rango elegido</p>
              <p className="text-2xl font-extrabold text-indigo-400 mt-1">
                Bs {kpis.ventasPeriodo.toFixed(2)}
              </p>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-400">Préstamos por cobrar</p>
              <p className="text-2xl font-extrabold text-amber-400 mt-1">
                Bs {kpis.prestamosPendientes.toFixed(2)}
              </p>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-400">Alertas stock / vencimiento</p>
              <div className="flex items-center gap-3 mt-1.5 text-sm font-bold">
                <span className="text-amber-300 flex items-center gap-1">
                  <AlertTriangle className="w-4 h-4" /> {kpis.bajoStockCount}
                </span>
                <span className="text-rose-300 flex items-center gap-1">
                  <CalendarClock className="w-4 h-4" /> {kpis.porVencerCount}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-400">Cobrado en Efectivo (rango)</p>
                <p className="text-xl font-bold text-emerald-400 mt-0.5">
                  Bs {kpis.efectivoTotal.toFixed(2)}
                </p>
              </div>
              <Banknote className="w-7 h-7 text-emerald-400/70" />
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-400">Cobrado por QR (rango)</p>
                <p className="text-xl font-bold text-sky-400 mt-0.5">
                  Bs {kpis.qrTotal.toFixed(2)}
                </p>
              </div>
              <QrCode className="w-7 h-7 text-sky-400/70" />
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-400">Pendiente en Préstamos</p>
                <p className="text-xl font-bold text-amber-400 mt-0.5">
                  Bs {kpis.prestamosPendientes.toFixed(2)}
                </p>
              </div>
              <HandCoins className="w-7 h-7 text-amber-400/70" />
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Ventas por día (según rango)</h3>
              <span className="text-xs text-slate-400">En Bolivianos (Bs)</span>
            </div>

            {resumenPorDia.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                No hay ventas válidas en las fechas seleccionadas.
              </p>
            ) : (
              <div className="space-y-2.5">
                {resumenPorDia.slice(0, 10).map((d) => {
                  const pct = Math.max(4, Math.round((d.total / maxDiaTotal) * 100))
                  return (
                    <div key={d.dia} className="space-y-1">
                      <div className="flex justify-between text-xs sm:text-sm">
                        <span className="font-mono text-slate-300">{d.dia}</span>
                        <span className="font-bold text-emerald-400">
                          Bs {d.total.toFixed(2)}{' '}
                          <span className="text-xs text-slate-400 font-normal">
                            ({d.ventas} {d.ventas === 1 ? 'venta' : 'ventas'})
                          </span>
                        </span>
                      </div>
                      <div className="w-full h-2.5 rounded-full bg-slate-950 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-indigo-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {seccion === 'ventas' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-base">Historial de ventas ({ventasTabla.length})</h3>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {[
                { id: 'todos', label: 'Todos' },
                { id: 'efectivo', label: 'Efectivo' },
                { id: 'qr', label: 'QR' },
                { id: 'prestamo', label: 'Préstamos' },
                { id: 'anuladas', label: 'Anuladas' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setFiltroMetodo(m.id)}
                  className={`px-3 py-1.5 rounded-xl font-semibold ${
                    filtroMetodo === m.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-950 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-950/70 text-slate-400 border-b border-slate-800 text-xs uppercase">
                <tr>
                  <th className="px-3 py-2.5">Fecha</th>
                  <th className="px-3 py-2.5">Sucursal</th>
                  <th className="px-3 py-2.5">Método</th>
                  <th className="px-3 py-2.5">Estado / Cliente</th>
                  <th className="px-3 py-2.5 text-right">Total (Bs)</th>
                  <th className="px-3 py-2.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {ventasTabla.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      No hay ventas en el rango o filtro seleccionado.
                    </td>
                  </tr>
                ) : (
                  ventasTabla.map((v) => {
                    const esPrestamoPendiente =
                      !v.anulada && v.metodo_pago === 'prestamo' && v.estado_pago !== 'pagado'
                    return (
                      <tr
                        key={v.id}
                        className={v.anulada ? 'opacity-50 bg-red-950/10' : 'hover:bg-slate-800/30'}
                      >
                        <td className="px-3 py-2.5 font-mono text-xs text-slate-300">
                          {formatoFechaCorta(v.creado_en)}
                        </td>
                        <td className="px-3 py-2.5 text-slate-300">
                          {nombreSucursal(v.sucursal_id)}
                        </td>
                        <td className="px-3 py-2.5 uppercase font-semibold text-xs">
                          <span
                            className={`px-2 py-0.5 rounded-full ${
                              v.anulada
                                ? 'bg-red-500/20 text-red-300'
                                : v.metodo_pago === 'efectivo'
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : v.metodo_pago === 'qr'
                                    ? 'bg-sky-500/15 text-sky-300'
                                    : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {v.anulada ? 'ANULADA' : v.metodo_pago}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-slate-300">
                          {v.anulada ? (
                            <span className="text-xs text-red-300">
                              {v.motivo_anulacion || 'Anulada'}
                            </span>
                          ) : v.metodo_pago === 'prestamo' ? (
                            <span>
                              <b>{v.cliente_prestamo || 'Sin nombre'}</b> —{' '}
                              <span
                                className={
                                  esPrestamoPendiente ? 'text-amber-400' : 'text-emerald-400'
                                }
                              >
                                {esPrestamoPendiente ? 'Pendiente' : 'Cobrado'}
                              </span>
                            </span>
                          ) : (
                            <span className="text-slate-400">Pagado</span>
                          )}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-bold ${
                            v.anulada ? 'line-through text-slate-500' : 'text-emerald-400'
                          }`}
                        >
                          {Number(v.total).toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => abrirDetalleVenta(v)}
                              title="Ver productos vendidos"
                              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 text-xs font-medium inline-flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Detalle
                            </button>

                            {esPrestamoPendiente && (
                              <button
                                type="button"
                                onClick={() => marcarPrestamoPagado(v)}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/40 text-emerald-300 text-xs font-semibold"
                              >
                                Cobrar
                              </button>
                            )}

                            {!v.anulada && (
                              <button
                                type="button"
                                onClick={() => {
                                  setVentaAnularModal(v)
                                  setMotivoAnulacion('')
                                }}
                                title="Anular venta y devolver stock"
                                className="px-2.5 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/30 text-red-300 text-xs font-medium inline-flex items-center gap-1"
                              >
                                <Ban className="w-3.5 h-3.5" />
                                Anular
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {seccion === 'cajas' && (
        <div className="space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
            <h3 className="font-bold text-base">Resumen de ventas por día (rango elegido)</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-950/70 text-slate-400 border-b border-slate-800 text-xs uppercase">
                  <tr>
                    <th className="px-3 py-2.5">Día</th>
                    <th className="px-3 py-2.5 text-right">Ventas</th>
                    <th className="px-3 py-2.5 text-right">Efectivo</th>
                    <th className="px-3 py-2.5 text-right">QR</th>
                    <th className="px-3 py-2.5 text-right">Préstamos</th>
                    <th className="px-3 py-2.5 text-right">Total día (Bs)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {resumenPorDia.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                        Sin ventas diarias en estas fechas.
                      </td>
                    </tr>
                  ) : (
                    resumenPorDia.map((r) => (
                      <tr key={r.dia} className="hover:bg-slate-800/30">
                        <td className="px-3 py-2.5 font-mono">{r.dia}</td>
                        <td className="px-3 py-2.5 text-right">{r.ventas}</td>
                        <td className="px-3 py-2.5 text-right text-emerald-400">
                          {r.efectivo.toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-sky-400">
                          {r.qr.toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-amber-400">
                          {r.prestamo.toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-extrabold text-slate-100">
                          Bs {r.total.toFixed(2)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
            <h3 className="font-bold text-base">Historial de aperturas y cierres de caja</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-950/70 text-slate-400 border-b border-slate-800 text-xs uppercase">
                  <tr>
                    <th className="px-3 py-2.5">Apertura</th>
                    <th className="px-3 py-2.5">Sucursal</th>
                    <th className="px-3 py-2.5">Estado</th>
                    <th className="px-3 py-2.5 text-right">Inicial (Bs)</th>
                    <th className="px-3 py-2.5 text-right">Cierre contado (Bs)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {cajasFiltradas.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                        No hay cajas en estas fechas.
                      </td>
                    </tr>
                  ) : (
                    cajasFiltradas.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-800/30">
                        <td className="px-3 py-2.5 font-mono text-xs">
                          {formatoFechaCorta(c.abierta_en)}
                        </td>
                        <td className="px-3 py-2.5">{nombreSucursal(c.sucursal_id)}</td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                              c.estado === 'abierta'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {c.estado}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {Number(c.monto_inicial).toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-emerald-400">
                          {c.monto_cierre_declarado !== null
                            ? Number(c.monto_cierre_declarado).toFixed(2)
                            : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {seccion === 'transferencias' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={ejecutarTransferencia}
            className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3.5"
          >
            <h3 className="font-bold text-base flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-indigo-400" />
              Nueva transferencia entre sucursales
            </h3>

            {sucursales.length < 2 && (
              <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs">
                Crea al menos 2 sucursales desde <b>Inventario → Nueva sucursal</b> para transferir
                stock.
              </div>
            )}

            {mismaSucursalTransf && (
              <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300 text-xs">
                La sucursal de origen y destino son iguales. Elige otra sucursal de destino.
              </div>
            )}

            <div>
              <label className="block text-xs text-slate-400 mb-1">Sucursal Origen</label>
              <select
                value={origenId}
                onChange={(e) => setOrigenId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm"
              >
                {sucursales.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Sucursal Destino</label>
              <select
                value={destinoId}
                onChange={(e) => setDestinoId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm"
              >
                {sucursales.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Producto a enviar</label>
              <select
                value={productoTransfId}
                onChange={(e) => setProductoTransfId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm"
              >
                {productos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-400 mt-1">
                Disponible en origen: <b className="text-emerald-400">{stockEnOrigen}</b>
              </p>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Cantidad a transferir *</label>
              <input
                type="number"
                step="0.001"
                min="0.001"
                required
                value={cantidadTransf}
                onChange={(e) => setCantidadTransf(e.target.value)}
                placeholder="Ej. 5"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm"
              />
              {excedeStockTransf && (
                <p className="text-xs text-red-400 mt-1">
                  Supera el stock disponible en origen ({stockEnOrigen}).
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Nota / Observación</label>
              <input
                type="text"
                value={notaTransf}
                onChange={(e) => setNotaTransf(e.target.value)}
                placeholder="Opcional"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={
                transfiriendo ||
                sucursales.length < 2 ||
                mismaSucursalTransf ||
                excedeStockTransf
              }
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 font-semibold text-sm transition"
            >
              {transfiriendo ? 'Transfiriendo...' : 'Transferir stock'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
            <h3 className="font-bold text-base">Historial de transferencias</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-950/70 text-slate-400 border-b border-slate-800 text-xs uppercase">
                  <tr>
                    <th className="px-3 py-2.5">Fecha</th>
                    <th className="px-3 py-2.5">Producto</th>
                    <th className="px-3 py-2.5">Origen → Destino</th>
                    <th className="px-3 py-2.5 text-right">Cant.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {transferencias.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                        Aún no hay transferencias registradas.
                      </td>
                    </tr>
                  ) : (
                    transferencias.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-800/30">
                        <td className="px-3 py-2.5 font-mono text-xs text-slate-300">
                          {formatoFechaCorta(t.creado_en)}
                        </td>
                        <td className="px-3 py-2.5 font-medium text-slate-100">
                          {nombreProducto(t.producto_id)}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-300">
                          {nombreSucursal(t.sucursal_origen_id)} →{' '}
                          <b className="text-indigo-300">{nombreSucursal(t.sucursal_destino_id)}</b>
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold text-emerald-400">
                          {Number(t.cantidad)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {seccion === 'reportes' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <h3 className="font-bold text-base">Reporte de Ventas</h3>
              <p className="text-xs sm:text-sm text-slate-400">
                Descarga en CSV las ventas filtradas desde <b>{fechaDesde || 'el inicio'}</b>{' '}
                hasta <b>{fechaHasta || 'hoy'}</b>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => exportarCsv('ventas')}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-semibold text-xs sm:text-sm flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              Descargar CSV Ventas ({ventasFiltradas.length})
            </button>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <h3 className="font-bold text-base">Resumen por Día</h3>
              <p className="text-xs sm:text-sm text-slate-400">
                Totales diarios de efectivo, QR y préstamos dentro del rango seleccionado.
              </p>
            </div>
            <button
              type="button"
              onClick={() => exportarCsv('dias')}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 font-semibold text-xs sm:text-sm flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              Descargar CSV Diario ({resumenPorDia.length} días)
            </button>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <h3 className="font-bold text-base">Stock Centralizado</h3>
              <p className="text-xs sm:text-sm text-slate-400">
                Inventario total sumando todas las sucursales con su precio de venta actual.
              </p>
            </div>
            <button
              type="button"
              onClick={() => exportarCsv('stock')}
              className="w-full py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 font-semibold text-xs sm:text-sm flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              Descargar CSV Stock
            </button>
          </div>
        </div>
      )}

      {/* Modal Detalle de Productos Vendidos en una Venta */}
      {ventaDetalleModal && (
        <div className="fixed inset-0 z-40 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="font-bold text-base">Detalle de venta</h3>
                <p className="text-xs text-slate-400">
                  {formatoFechaCorta(ventaDetalleModal.creado_en)} •{' '}
                  {nombreSucursal(ventaDetalleModal.sucursal_id)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setVentaDetalleModal(null)}
                className="p-1.5 rounded-lg bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {cargandoDetalles ? (
              <p className="text-sm text-slate-400 py-6 text-center">Cargando productos...</p>
            ) : detallesVenta.length === 0 ? (
              <p className="text-sm text-slate-400 py-6 text-center">
                No se encontraron líneas de detalle para esta venta.
              </p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {detallesVenta.map((item) => (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between text-xs sm:text-sm"
                  >
                    <div>
                      <p className="font-semibold text-slate-100">
                        {nombreProducto(item.producto_id)}
                      </p>
                      <p className="text-xs text-slate-400">
                        {Number(item.cantidad)} × Bs {Number(item.precio_unitario).toFixed(2)}
                      </p>
                    </div>
                    <span className="font-bold text-emerald-400">
                      Bs {Number(item.subtotal).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-3 border-t border-slate-800 flex items-center justify-between gap-2">
              <span className="text-xs text-slate-400 uppercase">
                Método: <b>{ventaDetalleModal.metodo_pago}</b>
              </span>
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold text-emerald-400">
                  Bs {Number(ventaDetalleModal.total).toFixed(2)}
                </span>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold inline-flex items-center gap-1"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimir
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Anular Venta */}
      {ventaAnularModal && (
        <div className="fixed inset-0 z-40 bg-black/80 flex items-center justify-center p-4">
          <form
            onSubmit={confirmarAnulacionVenta}
            className="w-full max-w-sm bg-slate-900 border border-red-500/40 rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center gap-2.5 text-red-400">
              <Ban className="w-5 h-5" />
              <h3 className="font-bold text-base text-slate-100">Anular venta</h3>
            </div>

            <p className="text-xs sm:text-sm text-slate-300">
              Se anulará la venta de{' '}
              <b className="text-white">Bs {Number(ventaAnularModal.total).toFixed(2)}</b> y se
              devolverán los productos al stock de{' '}
              <b>{nombreSucursal(ventaAnularModal.sucursal_id)}</b>.
            </p>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Motivo de anulación *</label>
              <input
                type="text"
                required
                autoFocus
                value={motivoAnulacion}
                onChange={(e) => setMotivoAnulacion(e.target.value)}
                placeholder="Ej. Error al escanear producto / cliente devolvió"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVentaAnularModal(null)}
                disabled={anulando}
                className="px-3.5 py-2 rounded-xl bg-slate-800 text-xs"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={anulando}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold text-xs disabled:opacity-50"
              >
                {anulando ? 'Anulando...' : 'Confirmar anulación'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}