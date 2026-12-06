import { useEffect, useMemo, useState, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import type { Producto } from '../types/database'
import {
  guardarEnColaOffline,
  leerColaOffline,
  sincronizarStockSucursalYTotal,
  sincronizarVentasOffline,
} from '../lib/posSync'
import {
  ScanBarcode,
  Camera,
  Search,
  ShoppingCart,
  Trash2,
  Plus,
  Minus,
  Banknote,
  QrCode,
  HandCoins,
  CheckCircle2,
  X,
  Lock,
  Unlock,
  Upload,
  Receipt,
  Keyboard,
  Store,
  Type,
  Candy,
  WifiOff,
  RefreshCw,
  Printer,
} from 'lucide-react'

interface Sucursal {
  id: string
  nombre: string
  direccion: string | null
  activa: boolean
}

interface InventarioSucursalRow {
  id: string
  sucursal_id: string
  producto_id: string
  stock_actual: number
  stock_minimo: number
}

interface PosViewProps {
  esAdmin: boolean
  onAbrirCamara: (onCodigo: (codigo: string) => void) => void
  sucursalId?: string | null
  onCambiarSucursal?: (id: string) => void
}

interface ItemCarrito {
  producto: Producto
  cantidad: number
}

interface CajaSesion {
  id: string
  sucursal_id: string | null
  monto_inicial: number
  estado: 'abierta' | 'cerrada'
  abierta_en: string
}

interface VentaResumen {
  id: string
  total: number
  metodo_pago: 'efectivo' | 'qr' | 'mixto' | 'prestamo'
  monto_efectivo: number
  monto_qr: number
  monto_prestamo: number
  cliente_prestamo: string | null
  creado_en: string
}

interface ComprobanteData {
  fecha: string
  sucursal: string
  metodo: string
  clientePrestamo: string | null
  items: Array<{ nombre: string; cantidad: number; precio: number; subtotal: number }>
  total: number
  cambio: number
  offline?: boolean
}

export function PosView({
  esAdmin,
  onAbrirCamara,
  sucursalId,
  onCambiarSucursal,
}: PosViewProps) {
  const [productos, setProductos] = useState<Producto[]>([])
  const [sucursales, setSucursales] = useState<Sucursal[]>([])
  const [sucursalActual, setSucursalActual] = useState<string>(sucursalId ?? '')
  const [invSucursal, setInvSucursal] = useState<Record<string, InventarioSucursalRow>>({})

  const [letraGrande, setLetraGrande] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mamachela2_letra_grande') === '1'
    } catch {
      return false
    }
  })

  const [busqueda, setBusqueda] = useState('')
  const [soloSueltosSinCodigo, setSoloSueltosSinCodigo] = useState(false)
  const [carrito, setCarrito] = useState<ItemCarrito[]>([])
  const [cargando, setCargando] = useState(true)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [pendientesOffline, setPendientesOffline] = useState<number>(() => leerColaOffline().length)
  const [sincronizandoOffline, setSincronizandoOffline] = useState(false)

  // Caja actual
  const [cajaActiva, setCajaActiva] = useState<CajaSesion | null>(null)
  const [montoApertura, setMontoApertura] = useState('100')
  const [abriendoCaja, setAbriendoCaja] = useState(false)
  const [ventasTurno, setVentasTurno] = useState<VentaResumen[]>([])
  const [modalCierreAbierto, setModalCierreAbierto] = useState(false)
  const [efectivoContado, setEfectivoContado] = useState('')

  // Modal ingreso manual cuando no reconoce código
  const [modalCodigoManual, setModalCodigoManual] = useState(false)
  const [codigoManualInput, setCodigoManualInput] = useState('')

  // Imagen QR de la tienda
  const [qrImagen, setQrImagen] = useState<string | null>(null)
  const [qrTitular, setQrTitular] = useState('Mamá Chela 2')
  const [modalConfigQr, setModalConfigQr] = useState(false)

  // Modal de cobro
  const [modalCobro, setModalCobro] = useState(false)
  const [metodoPago, setMetodoPago] = useState<'efectivo' | 'qr' | 'prestamo'>('efectivo')
  const [efectivoRecibido, setEfectivoRecibido] = useState('')
  const [nombrePrestamo, setNombrePrestamo] = useState('')
  const [procesandoVenta, setProcesandoVenta] = useState(false)

  // Comprobante imprimible post-venta
  const [comprobante, setComprobante] = useState<ComprobanteData | null>(null)

  useEffect(() => {
    if (sucursalId && sucursalId !== sucursalActual) {
      setSucursalActual(sucursalId)
      setCarrito([])
    }
  }, [sucursalId, sucursalActual])

  const toggleLetraGrande = () => {
    setLetraGrande((prev) => {
      const next = !prev
      try {
        localStorage.setItem('mamachela2_letra_grande', next ? '1' : '0')
      } catch {
        // Ignorar errores de almacenamiento
      }
      return next
    })
  }

  const seleccionarSucursal = (id: string) => {
    setSucursalActual(id)
    setCarrito([])
    onCambiarSucursal?.(id)
  }

  const cargarTodo = useCallback(async () => {
    setCargando(true)
    setError(null)
    setPendientesOffline(leerColaOffline().length)

    const [
      { data: prods, error: errProds },
      { data: sucs },
      { data: allInv },
      { data: config },
    ] = await Promise.all([
      supabase.from('productos').select('*').eq('activo', true).order('nombre'),
      supabase.from('sucursales').select('*').eq('activa', true).order('creado_en'),
      supabase.from('inventario_sucursales').select('*'),
      supabase.from('configuracion_tienda').select('*').eq('id', 1).maybeSingle(),
    ])

    if (errProds) setError('Error cargando productos: ' + errProds.message)
    if (prods) setProductos(prods)

    const listaSucursales = (sucs as Sucursal[]) ?? []
    setSucursales(listaSucursales)

    const idEfectiva =
      (sucursalId && listaSucursales.some((s) => s.id === sucursalId) ? sucursalId : null) ||
      (sucursalActual && listaSucursales.some((s) => s.id === sucursalActual)
        ? sucursalActual
        : null) ||
      listaSucursales[0]?.id ||
      ''

    if (idEfectiva && idEfectiva !== sucursalActual) {
      setSucursalActual(idEfectiva)
      onCambiarSucursal?.(idEfectiva)
    }

    const mapaSucursal: Record<string, InventarioSucursalRow> = {}
    for (const row of (allInv as InventarioSucursalRow[]) ?? []) {
      if (idEfectiva && row.sucursal_id === idEfectiva) {
        mapaSucursal[row.producto_id] = row
      }
    }
    setInvSucursal(mapaSucursal)

    if (config) {
      setQrImagen(config.qr_imagen_base64 ?? null)
      setQrTitular(config.qr_titular || 'Mamá Chela 2')
    }

    let queryCaja = supabase
      .from('cajas')
      .select('*')
      .eq('estado', 'abierta')
      .order('abierta_en', { ascending: false })
      .limit(1)

    if (idEfectiva) {
      queryCaja = queryCaja.eq('sucursal_id', idEfectiva)
    }

    const { data: cajas, error: errCajas } = await queryCaja
    if (errCajas) setError('Error cargando caja: ' + errCajas.message)

    const sesion = cajas && cajas.length > 0 ? (cajas[0] as CajaSesion) : null
    setCajaActiva(sesion)

    if (sesion) {
      const { data: ventas } = await supabase
        .from('ventas')
        .select(
          'id, total, metodo_pago, monto_efectivo, monto_qr, monto_prestamo, cliente_prestamo, creado_en'
        )
        .eq('caja_id', sesion.id)
        .order('creado_en', { ascending: false })
      setVentasTurno((ventas as VentaResumen[]) ?? [])
    } else {
      setVentasTurno([])
    }

    setCargando(false)
  }, [sucursalId, sucursalActual, onCambiarSucursal])

  const ejecutarSyncOffline = useCallback(async () => {
    if (!navigator.onLine) {
      setError('Aún no hay conexión a internet para sincronizar.')
      return
    }
    setSincronizandoOffline(true)
    const res = await sincronizarVentasOffline()
    setSincronizandoOffline(false)
    setPendientesOffline(res.pendientes)
    if (res.sincronizadas > 0) {
      setMensaje(`Se sincronizaron ${res.sincronizadas} venta(s) guardadas sin internet.`)
      await cargarTodo()
    }
  }, [cargarTodo])

  useEffect(() => {
    cargarTodo()
  }, [cargarTodo])

  useEffect(() => {
    const onOnline = () => {
      if (leerColaOffline().length > 0) {
        ejecutarSyncOffline()
      }
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [ejecutarSyncOffline])

  const getStockDisponible = useCallback(
    (p: Producto) => {
      const fila = invSucursal[p.id]
      if (fila) return Number(fila.stock_actual) || 0
      return Number(p.stock_actual) || 0
    },
    [invSucursal]
  )

  const agregarAlCarrito = useCallback(
    (prod: Producto) => {
      setError(null)
      const disponible = getStockDisponible(prod)
      if (disponible <= 0) {
        setError(`Sin stock disponible en esta sucursal para "${prod.nombre}".`)
        return
      }

      setCarrito((prev) => {
        const idx = prev.findIndex((item) => item.producto.id === prod.id)
        if (idx >= 0) {
          const nuevaCant = prev[idx].cantidad + 1
          if (nuevaCant > disponible) {
            setError(`Solo quedan ${disponible} en sucursal para "${prod.nombre}".`)
            return prev
          }
          const copia = [...prev]
          copia[idx] = { ...copia[idx], cantidad: nuevaCant }
          return copia
        }
        return [...prev, { producto: prod, cantidad: 1 }]
      })
    },
    [getStockDisponible]
  )

  const actualizarCantidad = (productoId: string, nuevaCantidad: number) => {
    if (nuevaCantidad <= 0) {
      setCarrito((prev) => prev.filter((i) => i.producto.id !== productoId))
      return
    }
    setCarrito((prev) =>
      prev.map((item) => {
        if (item.producto.id !== productoId) return item
        const max = getStockDisponible(item.producto)
        if (nuevaCantidad > max) {
          setError(`Stock máximo en sucursal (${max}) para "${item.producto.nombre}".`)
          return item
        }
        return { ...item, cantidad: nuevaCantidad }
      })
    )
  }

  const manejarCodigoVenta = useCallback(
    (codigo: string) => {
      const limpio = codigo.trim()
      if (!limpio) return

      const encontrado = productos.find(
        (p) => (p.codigo_barras ?? '').trim().toLowerCase() === limpio.toLowerCase()
      )

      if (!encontrado) {
        setCodigoManualInput(limpio)
        setModalCodigoManual(true)
        setError(`No se reconoció el código "${limpio}". Puedes ingresarlo manualmente.`)
        return
      }

      agregarAlCarrito(encontrado)
      setMensaje(`Agregado: ${encontrado.nombre}`)
    },
    [productos, agregarAlCarrito]
  )

  const confirmarCodigoManual = (e: React.FormEvent) => {
    e.preventDefault()
    const limpio = codigoManualInput.trim()
    if (!limpio) return

    const match = productos.find(
      (p) =>
        (p.codigo_barras ?? '').trim().toLowerCase() === limpio.toLowerCase() ||
        p.nombre.toLowerCase().includes(limpio.toLowerCase())
    )

    if (!match) {
      setError(`El código o producto "${limpio}" no figura en el catálogo activo.`)
      return
    }

    setModalCodigoManual(false)
    setCodigoManualInput('')
    agregarAlCarrito(match)
    setMensaje(`Agregado al ticket: ${match.nombre}`)
  }

  useEffect(() => {
    let buffer = ''
    let ultimoTiempo = Date.now()

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        !cajaActiva ||
        modalCobro ||
        modalConfigQr ||
        modalCierreAbierto ||
        modalCodigoManual ||
        comprobante
      ) {
        return
      }
      const target = e.target as HTMLElement | null
      const enInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')

      const ahora = Date.now()
      if (ahora - ultimoTiempo > 120) buffer = ''
      ultimoTiempo = ahora

      if (e.key === 'Enter') {
        if (buffer.length >= 4 && !enInput) {
          e.preventDefault()
          const cod = buffer
          buffer = ''
          manejarCodigoVenta(cod)
        } else {
          buffer = ''
        }
        return
      }

      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        buffer += e.key
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    cajaActiva,
    modalCobro,
    modalConfigQr,
    modalCierreAbierto,
    modalCodigoManual,
    comprobante,
    manejarCodigoVenta,
  ])

  const totalCarrito = useMemo(
    () =>
      carrito.reduce(
        (acc, item) => acc + item.cantidad * Number(item.producto.precio_venta),
        0
      ),
    [carrito]
  )

  const abrirCaja = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setMensaje(null)
    setAbriendoCaja(true)

    const { data: userData } = await supabase.auth.getUser()
    const { data: creada, error: errCaja } = await supabase
      .from('cajas')
      .insert({
        usuario_id: userData.user?.id ?? null,
        sucursal_id: sucursalActual || null,
        monto_inicial: Number(montoApertura) || 0,
        estado: 'abierta',
      })
      .select()
      .single()

    setAbriendoCaja(false)

    if (errCaja) {
      setError('No se pudo abrir caja: ' + errCaja.message)
      return
    }

    if (creada) {
      setCajaActiva(creada as CajaSesion)
    }
    setMensaje('Caja abierta correctamente. ¡Ya puedes escanear o cobrar!')
    await cargarTodo()
  }

  const manejarSubidaQr = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setQrImagen(reader.result)
      }
    }
    reader.readAsDataURL(file)
  }

  const guardarConfigQr = async (e: React.FormEvent) => {
    e.preventDefault()
    const { error: errCfg } = await supabase.from('configuracion_tienda').upsert({
      id: 1,
      qr_imagen_base64: qrImagen,
      qr_titular: qrTitular.trim() || 'Mamá Chela 2',
      actualizado_en: new Date().toISOString(),
    })
    if (errCfg) {
      setError('Error al guardar QR: ' + errCfg.message)
      return
    }
    setModalConfigQr(false)
    setMensaje('Imagen QR guardada correctamente.')
  }

  const iniciarCobro = () => {
    if (carrito.length === 0) return
    for (const item of carrito) {
      const disp = getStockDisponible(item.producto)
      if (item.cantidad > disp) {
        setError(`Stock insuficiente en sucursal para "${item.producto.nombre}" (disp: ${disp}).`)
        return
      }
    }
    setError(null)
    setMetodoPago('efectivo')
    setEfectivoRecibido(totalCarrito.toFixed(2))
    setNombrePrestamo('')
    setModalCobro(true)
  }

  const cambioCalculado = useMemo(() => {
    if (metodoPago !== 'efectivo') return 0
    const pagado = Number(efectivoRecibido) || 0
    return Math.max(0, pagado - totalCarrito)
  }, [metodoPago, efectivoRecibido, totalCarrito])

  const confirmarVenta = async () => {
    if (!cajaActiva || carrito.length === 0) return

    let montoEfectivo = 0
    let montoQr = 0
    let montoPrestamo = 0
    let montoRecibido = totalCarrito
    let cambio = 0
    let clientePrestamo: string | null = null
    let estadoPago = 'pagado'

    if (metodoPago === 'efectivo') {
      montoRecibido = Number(efectivoRecibido) || 0
      if (montoRecibido < totalCarrito) {
        setError('El efectivo recibido es menor al total a cobrar.')
        return
      }
      montoEfectivo = totalCarrito
      cambio = montoRecibido - totalCarrito
    } else if (metodoPago === 'qr') {
      montoQr = totalCarrito
    } else {
      const persona = nombrePrestamo.trim()
      if (!persona) {
        setError('Ingresa el nombre de la persona a la que se le está prestando.')
        return
      }
      clientePrestamo = persona
      montoPrestamo = totalCarrito
      montoRecibido = 0
      estadoPago = 'pendiente_prestamo'
    }

    setProcesandoVenta(true)
    setError(null)

    const { data: userData } = await supabase.auth.getUser()
    const userId = userData.user?.id ?? null
    const sucEfectiva = sucursalActual || cajaActiva.sucursal_id || null

    const ventaPayload = {
      caja_id: cajaActiva.id,
      sucursal_id: sucEfectiva,
      usuario_id: userId,
      total: totalCarrito,
      metodo_pago: metodoPago,
      monto_efectivo: montoEfectivo,
      monto_qr: montoQr,
      monto_prestamo: montoPrestamo,
      monto_recibido: montoRecibido,
      cambio,
      cliente_prestamo: clientePrestamo,
      estado_pago: estadoPago,
    }

    const detallesPayload = carrito.map((item) => ({
      producto_id: item.producto.id,
      cantidad: item.cantidad,
      precio_unitario: Number(item.producto.precio_venta),
      subtotal: item.cantidad * Number(item.producto.precio_venta),
    }))

    const itemsStock = carrito.map((item) => ({
      producto_id: item.producto.id,
      sucursal_id: sucEfectiva,
      cantidad: item.cantidad,
      motivo:
        metodoPago === 'prestamo'
          ? `Préstamo a ${clientePrestamo}`
          : `Venta (${metodoPago.toUpperCase()})`,
    }))

    const snapshotItems = carrito.map((i) => ({
      nombre: i.producto.nombre,
      cantidad: i.cantidad,
      precio: Number(i.producto.precio_venta),
      subtotal: i.cantidad * Number(i.producto.precio_venta),
    }))

    const nombreSuc =
      sucursales.find((s) => s.id === sucEfectiva)?.nombre ?? 'Sucursal'

    // Si no hay red o falla la inserción en Supabase, guardar en cola offline
    if (!navigator.onLine) {
      guardarEnColaOffline({
        localId: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
        creadoEn: new Date().toISOString(),
        ventaPayload,
        detallesPayload,
        itemsStock,
      })
      setPendientesOffline(leerColaOffline().length)
      setProcesandoVenta(false)
      setModalCobro(false)
      setCarrito([])
      setMensaje('Sin internet: venta guardada en respaldo local para sincronizar.')
      setComprobante({
        fecha: new Date().toLocaleString('es-BO'),
        sucursal: nombreSuc,
        metodo: metodoPago.toUpperCase(),
        clientePrestamo,
        items: snapshotItems,
        total: totalCarrito,
        cambio,
        offline: true,
      })
      return
    }

    const { data: ventaCreada, error: errVenta } = await supabase
      .from('ventas')
      .insert(ventaPayload)
      .select()
      .single()

    if (errVenta || !ventaCreada) {
      guardarEnColaOffline({
        localId: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
        creadoEn: new Date().toISOString(),
        ventaPayload,
        detallesPayload,
        itemsStock,
      })
      setPendientesOffline(leerColaOffline().length)
      setProcesandoVenta(false)
      setModalCobro(false)
      setCarrito([])
      setMensaje('Conexión inestable: venta guardada en cola local para sincronizar.')
      setComprobante({
        fecha: new Date().toLocaleString('es-BO'),
        sucursal: nombreSuc,
        metodo: metodoPago.toUpperCase(),
        clientePrestamo,
        items: snapshotItems,
        total: totalCarrito,
        cambio,
        offline: true,
      })
      return
    }

    await supabase.from('venta_detalles').insert(
      detallesPayload.map((d) => ({
        ...d,
        venta_id: ventaCreada.id,
      }))
    )

    for (const item of carrito) {
      const stockAnterior = getStockDisponible(item.producto)
      const stockNuevo = Math.max(0, stockAnterior - item.cantidad)
      const filaActual = invSucursal[item.producto.id]

      await sincronizarStockSucursalYTotal({
        productoId: item.producto.id,
        sucursalId: sucEfectiva,
        nuevoStockSucursal: stockNuevo,
        stockMinimoSucursal: filaActual
          ? Number(filaActual.stock_minimo)
          : Number(item.producto.stock_minimo) || 2,
      })

      await supabase.from('movimientos_stock').insert({
        producto_id: item.producto.id,
        sucursal_id: sucEfectiva,
        usuario_id: userId,
        tipo: 'salida_venta',
        cantidad: item.cantidad,
        stock_anterior: stockAnterior,
        stock_nuevo: stockNuevo,
        motivo:
          metodoPago === 'prestamo'
            ? `Préstamo a ${clientePrestamo}`
            : `Venta (${metodoPago.toUpperCase()})`,
      })
    }

    setProcesandoVenta(false)
    setModalCobro(false)
    setCarrito([])

    if (metodoPago === 'prestamo') {
      setMensaje(
        `Préstamo registrado a nombre de "${clientePrestamo}" por Bs ${totalCarrito.toFixed(2)}.`
      )
    } else if (cambio > 0) {
      setMensaje(`¡Venta cobrada en efectivo! Cambio: Bs ${cambio.toFixed(2)}`)
    } else {
      setMensaje(
        `¡Venta de Bs ${totalCarrito.toFixed(2)} cobrada por ${metodoPago.toUpperCase()}!`
      )
    }

    setComprobante({
      fecha: new Date().toLocaleString('es-BO'),
      sucursal: nombreSuc,
      metodo: metodoPago.toUpperCase(),
      clientePrestamo,
      items: snapshotItems,
      total: totalCarrito,
      cambio,
    })

    await cargarTodo()
  }

  const resumenTurno = useMemo(() => {
    let totalEfectivo = 0
    let totalQr = 0
    let totalPrestamos = 0
    for (const v of ventasTurno) {
      totalEfectivo += Number(v.monto_efectivo) || 0
      totalQr += Number(v.monto_qr) || 0
      totalPrestamos += Number(v.monto_prestamo) || 0
    }
    const inicial = Number(cajaActiva?.monto_inicial) || 0
    return {
      cantidadVentas: ventasTurno.length,
      totalEfectivo,
      totalQr,
      totalPrestamos,
      efectivoEsperadoEnCaja: inicial + totalEfectivo,
    }
  }, [ventasTurno, cajaActiva])

  const cerrarCaja = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!cajaActiva) return
    const { error: errCerrar } = await supabase
      .from('cajas')
      .update({
        monto_cierre_declarado: Number(efectivoContado) || 0,
        estado: 'cerrada',
        cerrada_en: new Date().toISOString(),
      })
      .eq('id', cajaActiva.id)

    if (errCerrar) {
      setError('Error al cerrar caja: ' + errCerrar.message)
      return
    }
    setModalCierreAbierto(false)
    setCarrito([])
    setMensaje('Caja cerrada correctamente.')
    await cargarTodo()
  }

  const productosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    const base = soloSueltosSinCodigo
      ? productos.filter((p) => !(p.codigo_barras ?? '').trim())
      : productos

    if (!q) return base.slice(0, 30)
    return base.filter(
      (p) =>
        p.nombre.toLowerCase().includes(q) ||
        (p.codigo_barras ?? '').toLowerCase().includes(q)
    )
  }, [productos, busqueda, soloSueltosSinCodigo])

  const escalaTexto = letraGrande ? 'text-base sm:text-lg' : 'text-sm'
  const escalaBoton = letraGrande ? 'py-3 px-4 text-sm sm:text-base' : 'py-2.5 px-3.5 text-xs'

  if (cargando) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-slate-400">
        Cargando punto de venta...
      </div>
    )
  }

  if (!cajaActiva) {
    return (
      <div
        className={`max-w-md mx-auto bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 ${escalaTexto}`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-500/15 text-emerald-400">
              <Unlock className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-bold text-lg sm:text-xl">Apertura de Caja</h2>
              <p className="text-xs sm:text-sm text-slate-400">
                Selecciona sucursal, ingresa el monto inicial y abre la caja.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleLetraGrande}
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200"
            title="Cambiar tamaño de letra"
          >
            <Type className="w-4 h-4" />
          </button>
        </div>

        {sucursales.length > 0 && (
          <div>
            <label className="block text-xs sm:text-sm text-slate-400 mb-1">Sucursal</label>
            <select
              value={sucursalActual}
              onChange={(e) => seleccionarSucursal(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 font-semibold outline-none focus:border-emerald-500"
            >
              {sucursales.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
            </select>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300 text-xs sm:text-sm">
            {error}
          </div>
        )}

        <form onSubmit={abrirCaja} className="space-y-4">
          <div>
            <label className="block text-xs sm:text-sm text-slate-400 mb-1">Monto inicial (Bs)</label>
            <input
              type="number"
              step="0.50"
              min="0"
              required
              value={montoApertura}
              onChange={(e) => setMontoApertura(e.target.value)}
              className="w-full px-3 py-3 rounded-xl bg-slate-950 border border-slate-700 text-xl font-bold outline-none focus:border-emerald-500"
            />
          </div>
          <button
            type="submit"
            disabled={abriendoCaja}
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 font-bold text-sm sm:text-base transition"
          >
            {abriendoCaja ? 'Abriendo caja...' : 'Abrir caja'}
          </button>
        </form>
      </div>
    )
  }

  return (
    <div className={`space-y-4 ${escalaTexto}`}>
      {/* Barra de respaldo offline si hay ventas pendientes */}
      {pendientesOffline > 0 && (
        <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
          <span className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
            Hay <b>{pendientesOffline}</b> venta(s) guardada(s) sin internet pendientes de subir.
          </span>
          <button
            type="button"
            disabled={sincronizandoOffline}
            onClick={ejecutarSyncOffline}
            className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${sincronizandoOffline ? 'animate-spin' : ''}`} />
            {sincronizandoOffline ? 'Sincronizando...' : 'Sincronizar ahora'}
          </button>
        </div>
      )}

      {/* Barra superior de sucursal, caja y letra grande */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm">
          {sucursales.length > 0 && (
            <div className="flex items-center gap-1.5">
              <Store className="w-4 h-4 text-emerald-400 shrink-0" />
              <select
                value={sucursalActual}
                onChange={(e) => seleccionarSucursal(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-700 font-semibold text-slate-100 outline-none focus:border-emerald-500"
              >
                {sucursales.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </div>
          )}

          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 font-semibold">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            Caja abierta
          </span>
          <span className="text-slate-400">
            Ventas: <b className="text-slate-100">{resumenTurno.cantidadVentas}</b>
          </span>
          <span className="text-slate-400">
            Efectivo: <b className="text-emerald-400">Bs {resumenTurno.totalEfectivo.toFixed(2)}</b>
          </span>
          <span className="text-slate-400">
            QR: <b className="text-sky-400">Bs {resumenTurno.totalQr.toFixed(2)}</b>
          </span>
          <span className="text-slate-400">
            Préstamos: <b className="text-amber-400">Bs {resumenTurno.totalPrestamos.toFixed(2)}</b>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleLetraGrande}
            className={`px-3 py-1.5 rounded-xl border text-xs sm:text-sm font-medium flex items-center gap-1.5 transition ${
              letraGrande
                ? 'bg-emerald-600/20 border-emerald-500 text-emerald-300'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Type className="w-4 h-4" />
            {letraGrande ? 'Letra grande: ON' : 'Letra grande'}
          </button>

          <button
            type="button"
            onClick={() => {
              setCodigoManualInput('')
              setModalCodigoManual(true)
            }}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs sm:text-sm font-medium flex items-center gap-1.5 transition"
          >
            <Keyboard className="w-4 h-4 text-emerald-400" />
            Meter código
          </button>

          {esAdmin && (
            <button
              type="button"
              onClick={() => setModalConfigQr(true)}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 text-xs sm:text-sm font-medium flex items-center gap-1.5 transition"
            >
              <QrCode className="w-4 h-4" />
              QR
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setEfectivoContado(resumenTurno.efectivoEsperadoEnCaja.toFixed(2))
              setModalCierreAbierto(true)
            }}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-amber-500/20 text-amber-300 text-xs sm:text-sm font-medium flex items-center gap-1.5 transition"
          >
            <Lock className="w-4 h-4" />
            Cerrar caja
          </button>
        </div>
      </div>

      {mensaje && (
        <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            {mensaje}
          </span>
          <button onClick={() => setMensaje(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button onClick={() => setError(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Grid principal: Productos + Ticket */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 space-y-3">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 space-y-2.5">
            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Buscar producto o código..."
                  className={`w-full pl-9 pr-3 rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 outline-none ${
                    letraGrande ? 'py-3 text-base' : 'py-2.5 text-sm'
                  }`}
                />
              </div>

              <button
                type="button"
                onClick={() => setSoloSueltosSinCodigo((v) => !v)}
                className={`rounded-xl border font-semibold flex items-center gap-1.5 shrink-0 transition ${escalaBoton} ${
                  soloSueltosSinCodigo
                    ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                    : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                }`}
              >
                <Candy className="w-4 h-4" />
                <span>Sueltos / Sin código</span>
              </button>

              <button
                type="button"
                onClick={() => onAbrirCamara(manejarCodigoVenta)}
                className={`rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold flex items-center gap-1.5 shrink-0 ${escalaBoton}`}
              >
                <Camera className="w-4 h-4" />
                <span>Escanear</span>
              </button>
            </div>
            <p className="text-xs text-slate-400 flex items-center gap-1.5">
              <ScanBarcode className="w-4 h-4 text-emerald-400 shrink-0" />
              Usa <b>Sueltos / Sin código</b> para chicles, chupetes o golosinas al toque sin escanear.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {productosFiltrados.map((p) => {
              const stockSuc = getStockDisponible(p)
              const sinStock = stockSuc <= 0
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={sinStock}
                  onClick={() => agregarAlCarrito(p)}
                  className={`text-left p-3.5 rounded-2xl border transition flex flex-col justify-between gap-2 ${
                    sinStock
                      ? 'bg-slate-900/40 border-slate-800/60 opacity-50 cursor-not-allowed'
                      : 'bg-slate-900 border-slate-800 hover:border-emerald-500/50 active:scale-[0.98]'
                  }`}
                >
                  <p
                    className={`font-semibold text-slate-100 line-clamp-2 ${
                      letraGrande ? 'text-base' : 'text-sm'
                    }`}
                  >
                    {p.nombre}
                  </p>
                  <div className="flex items-center justify-between pt-1.5 border-t border-slate-800/70">
                    <span
                      className={`font-extrabold text-emerald-400 ${
                        letraGrande ? 'text-base sm:text-lg' : 'text-sm'
                      }`}
                    >
                      Bs {Number(p.precio_venta).toFixed(2)}
                    </span>
                    <span className="text-xs text-slate-400">Stock: {stockSuc}</span>
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        {/* Ticket de venta */}
        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between min-h-[380px]">
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <h3
                className={`font-bold flex items-center gap-2 ${
                  letraGrande ? 'text-lg sm:text-xl' : 'text-base'
                }`}
              >
                <ShoppingCart className="w-5 h-5 text-emerald-400" />
                Ticket de venta
              </h3>
              {carrito.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCarrito([])}
                  className="text-xs sm:text-sm text-red-400 hover:text-red-300"
                >
                  Vaciar
                </button>
              )}
            </div>

            {carrito.length === 0 ? (
              <div className="py-14 text-center text-slate-500 space-y-1">
                <Receipt className="w-8 h-8 mx-auto opacity-40" />
                <p>El ticket está vacío</p>
                <p className="text-xs sm:text-sm">Escanea, mete código manual o toca un producto</p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
                {carrito.map(({ producto, cantidad }) => (
                  <div
                    key={producto.id}
                    className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        className={`font-medium text-slate-100 truncate ${
                          letraGrande ? 'text-base' : 'text-sm'
                        }`}
                      >
                        {producto.nombre}
                      </p>
                      <p className="text-xs text-slate-400">
                        Bs {Number(producto.precio_venta).toFixed(2)} c/u
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => actualizarCantidad(producto.id, cantidad - 1)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="w-8 text-center font-bold">{cantidad}</span>
                      <button
                        type="button"
                        onClick={() => actualizarCantidad(producto.id, cantidad + 1)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="text-right w-16 shrink-0">
                      <p className="font-bold text-emerald-400">
                        {(cantidad * Number(producto.precio_venta)).toFixed(2)}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => actualizarCantidad(producto.id, 0)}
                      className="text-slate-500 hover:text-red-400 p-1"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-800 space-y-3 mt-4">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Total a cobrar</span>
              <span
                className={`font-extrabold text-emerald-400 ${
                  letraGrande ? 'text-3xl' : 'text-2xl'
                }`}
              >
                Bs {totalCarrito.toFixed(2)}
              </span>
            </div>

            <button
              type="button"
              disabled={carrito.length === 0}
              onClick={iniciarCobro}
              className={`w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 font-bold shadow-lg transition ${
                letraGrande ? 'py-3.5 text-base sm:text-lg' : 'py-3 text-sm'
              }`}
            >
              Cobrar venta
            </button>
          </div>
        </div>
      </div>

      {/* Modal para ingresar o corregir código de barras manualmente */}
      {modalCodigoManual && (
        <div className="fixed inset-0 z-40 bg-black/80 flex items-center justify-center p-4">
          <form
            onSubmit={confirmarCodigoManual}
            className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Ingresar código de barras</h3>
              <button type="button" onClick={() => setModalCodigoManual(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Escribe el código de barras o nombre del producto
              </label>
              <input
                type="text"
                autoFocus
                required
                value={codigoManualInput}
                onChange={(e) => setCodigoManualInput(e.target.value)}
                placeholder="Ej. 7771234567890"
                className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm outline-none focus:border-emerald-500"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalCodigoManual(false)}
                className="px-3.5 py-2 rounded-xl bg-slate-800 text-xs"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-semibold text-xs"
              >
                Buscar y agregar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal de Cobro: Efectivo / QR / Préstamo */}
      {modalCobro && (
        <div className="fixed inset-0 z-40 bg-black/80 flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl my-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-bold text-lg">Seleccionar método de cobro</h3>
              <button onClick={() => setModalCobro(false)} className="p-1 rounded-lg bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-center">
              <p className="text-xs text-slate-400">Monto total</p>
              <p className="text-3xl font-extrabold text-emerald-400">
                Bs {totalCarrito.toFixed(2)}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setMetodoPago('efectivo')}
                className={`py-3 rounded-xl border text-xs sm:text-sm font-semibold flex flex-col items-center gap-1 transition ${
                  metodoPago === 'efectivo'
                    ? 'bg-emerald-600/20 border-emerald-500 text-emerald-300'
                    : 'bg-slate-950 border-slate-800 text-slate-400'
                }`}
              >
                <Banknote className="w-5 h-5" />
                Efectivo
              </button>

              <button
                type="button"
                onClick={() => setMetodoPago('qr')}
                className={`py-3 rounded-xl border text-xs sm:text-sm font-semibold flex flex-col items-center gap-1 transition ${
                  metodoPago === 'qr'
                    ? 'bg-sky-600/20 border-sky-500 text-sky-300'
                    : 'bg-slate-950 border-slate-800 text-slate-400'
                }`}
              >
                <QrCode className="w-5 h-5" />
                QR
              </button>

              <button
                type="button"
                onClick={() => setMetodoPago('prestamo')}
                className={`py-3 rounded-xl border text-xs sm:text-sm font-semibold flex flex-col items-center gap-1 transition ${
                  metodoPago === 'prestamo'
                    ? 'bg-amber-600/20 border-amber-500 text-amber-300'
                    : 'bg-slate-950 border-slate-800 text-slate-400'
                }`}
              >
                <HandCoins className="w-5 h-5" />
                Préstamo
              </button>
            </div>

            {metodoPago === 'efectivo' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Efectivo recibido (Bs)
                  </label>
                  <input
                    type="number"
                    step="0.50"
                    min="0"
                    autoFocus
                    value={efectivoRecibido}
                    onChange={(e) => setEfectivoRecibido(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-lg font-bold outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between">
                  <span className="text-xs sm:text-sm text-slate-300">Cambio a devolver:</span>
                  <span className="text-xl font-bold text-emerald-400">
                    Bs {cambioCalculado.toFixed(2)}
                  </span>
                </div>
              </div>
            )}

            {metodoPago === 'qr' && (
              <div className="space-y-3 text-center">
                {qrImagen ? (
                  <div className="bg-white p-3 rounded-2xl inline-block mx-auto shadow-lg">
                    <img
                      src={qrImagen}
                      alt="QR de cobro"
                      className="w-56 h-56 object-contain mx-auto"
                    />
                    <p className="text-slate-900 font-bold text-xs mt-1">{qrTitular}</p>
                    <p className="text-emerald-700 font-extrabold text-sm">
                      Bs {totalCarrito.toFixed(2)}
                    </p>
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-slate-950 border border-dashed border-slate-700 text-xs text-slate-400 space-y-2">
                    <p>No has cargado la imagen de tu QR todavía.</p>
                    {esAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          setModalCobro(false)
                          setModalConfigQr(true)
                        }}
                        className="px-3 py-1.5 rounded-lg bg-sky-600 text-white font-semibold"
                      >
                        Subir imagen QR
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {metodoPago === 'prestamo' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Nombre de la persona a la que se le presta *
                  </label>
                  <input
                    type="text"
                    autoFocus
                    required
                    value={nombrePrestamo}
                    onChange={(e) => setNombrePrestamo(e.target.value)}
                    placeholder="Ej. Doña María / Juan Pérez"
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-amber-500/50 text-sm outline-none focus:border-amber-400"
                  />
                </div>
                <p className="text-xs text-amber-300/90 bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5">
                  Quedará registrado como préstamo por <b>Bs {totalCarrito.toFixed(2)}</b> y se
                  descontará el stock en esta sucursal.
                </p>
              </div>
            )}

            <button
              type="button"
              disabled={procesandoVenta}
              onClick={confirmarVenta}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-bold text-sm sm:text-base disabled:opacity-50"
            >
              {procesandoVenta ? 'Guardando...' : 'Confirmar y registrar'}
            </button>
          </div>
        </div>
      )}

      {/* Modal Comprobante / Ticket Imprimible */}
      {comprobante && (
        <div className="fixed inset-0 z-40 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white text-slate-900 rounded-2xl p-5 space-y-3 shadow-2xl">
            <div className="text-center border-b border-slate-200 pb-2.5">
              <h3 className="font-extrabold text-lg">Mamá Chela 2</h3>
              <p className="text-xs text-slate-600">{comprobante.sucursal}</p>
              <p className="text-[11px] text-slate-500">{comprobante.fecha}</p>
              {comprobante.offline && (
                <p className="text-[11px] font-bold text-amber-700 mt-1">
                  Guardado sin conexión (pendiente de sync)
                </p>
              )}
            </div>

            <div className="space-y-1.5 text-xs">
              {comprobante.items.map((it, idx) => (
                <div key={idx} className="flex justify-between">
                  <span>
                    {it.cantidad} × {it.nombre}
                  </span>
                  <span className="font-semibold">Bs {it.subtotal.toFixed(2)}</span>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-200 pt-2.5 space-y-1 text-xs">
              <div className="flex justify-between">
                <span>Método:</span>
                <b className="uppercase">{comprobante.metodo}</b>
              </div>
              {comprobante.clientePrestamo && (
                <div className="flex justify-between text-amber-800">
                  <span>Deudor:</span>
                  <b>{comprobante.clientePrestamo}</b>
                </div>
              )}
              {comprobante.cambio > 0 && (
                <div className="flex justify-between">
                  <span>Cambio:</span>
                  <b>Bs {comprobante.cambio.toFixed(2)}</b>
                </div>
              )}
              <div className="flex justify-between text-base font-extrabold pt-1 border-t border-slate-200">
                <span>Total:</span>
                <span>Bs {comprobante.total.toFixed(2)}</span>
              </div>
            </div>

            <div className="flex gap-2 pt-2 print:hidden">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                Imprimir
              </button>
              <button
                type="button"
                onClick={() => setComprobante(null)}
                className="flex-1 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"
              >
                Listo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Configurar Imagen QR */}
      {modalConfigQr && (
        <div className="fixed inset-0 z-40 bg-black/80 flex items-center justify-center p-4">
          <form
            onSubmit={guardarConfigQr}
            className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Imagen QR de cobro</h3>
              <button type="button" onClick={() => setModalConfigQr(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Titular</label>
              <input
                type="text"
                value={qrTitular}
                onChange={(e) => setQrTitular(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm"
              />
            </div>

            <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium cursor-pointer">
              <Upload className="w-4 h-4 text-sky-400" />
              <span>Elegir imagen QR</span>
              <input type="file" accept="image/*" onChange={manejarSubidaQr} className="hidden" />
            </label>

            {qrImagen && (
              <div className="bg-white p-2.5 rounded-xl w-44 mx-auto">
                <img src={qrImagen} alt="QR" className="w-40 h-40 object-contain mx-auto" />
              </div>
            )}

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-semibold text-xs"
            >
              Guardar QR
            </button>
          </form>
        </div>
      )}

      {/* Modal Cierre de Caja */}
      {modalCierreAbierto && (
        <div className="fixed inset-0 z-40 bg-black/80 flex items-center justify-center p-4">
          <form
            onSubmit={cerrarCaja}
            className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Cierre de Caja</h3>
              <button type="button" onClick={() => setModalCierreAbierto(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-400">Monto inicial:</span>
                <span>Bs {Number(cajaActiva.monto_inicial).toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Ventas efectivo:</span>
                <span className="text-emerald-400">+ Bs {resumenTurno.totalEfectivo.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Ventas QR:</span>
                <span className="text-sky-400">Bs {resumenTurno.totalQr.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Préstamos del turno:</span>
                <span className="text-amber-400">Bs {resumenTurno.totalPrestamos.toFixed(2)}</span>
              </div>
              <div className="flex justify-between pt-1.5 border-t border-slate-800 font-bold text-sm">
                <span>Efectivo esperado:</span>
                <span className="text-emerald-400">
                  Bs {resumenTurno.efectivoEsperadoEnCaja.toFixed(2)}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Efectivo contado en caja (Bs)
              </label>
              <input
                type="number"
                step="0.50"
                min="0"
                required
                value={efectivoContado}
                onChange={(e) => setEfectivoContado(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-base font-bold"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 font-semibold text-xs"
            >
              Cerrar caja
            </button>
          </form>
        </div>
      )}
    </div>
  )
}