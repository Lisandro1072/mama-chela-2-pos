import { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'
import type { Categoria, Producto } from '../types/database'
import {
  ScanBarcode,
  Camera,
  Plus,
  Search,
  AlertTriangle,
  PackagePlus,
  Pencil,
  Trash2,
  CheckCircle2,
  X,
  Boxes,
  Wallet,
  Filter,
  Store,
  Type,
  Building2,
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

interface InventarioViewProps {
  esAdmin: boolean
  onAbrirCamara: (onCodigo: (codigo: string) => void) => void
  ultimoCodigoEscaneado: string | null
  sucursalId?: string | null
  onCambiarSucursal?: (id: string) => void
}

const formInicial = {
  id: '' as string,
  codigo_barras: '',
  nombre: '',
  categoria_id: '',
  precio_costo: '0',
  precio_venta: '0',
  stock_actual: '0',
  stock_minimo: '2',
  permite_decimales: false,
  fecha_vencimiento: '',
}

export function InventarioView({
  esAdmin,
  onAbrirCamara,
  ultimoCodigoEscaneado,
  sucursalId,
  onCambiarSucursal,
}: InventarioViewProps) {
  const [productos, setProductos] = useState<Producto[]>([])
  const [categorias, setCategorias] = useState<Categoria[]>([])
  const [sucursales, setSucursales] = useState<Sucursal[]>([])
  const [sucursalActual, setSucursalActual] = useState<string>(sucursalId ?? '')
  const [invSucursal, setInvSucursal] = useState<Record<string, InventarioSucursalRow>>({})
  const [totalesPorProducto, setTotalesPorProducto] = useState<Record<string, number>>({})

  const [letraGrande, setLetraGrande] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mamachela2_letra_grande') === '1'
    } catch {
      return false
    }
  })

  const [busqueda, setBusqueda] = useState('')
  const [categoriaFiltro, setCategoriaFiltro] = useState('')
  const [soloBajoStock, setSoloBajoStock] = useState(false)
  const [cargando, setCargando] = useState(true)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Modal crear/editar producto
  const [modalAbierto, setModalAbierto] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [form, setForm] = useState(formInicial)

  // Modal entrada rápida de stock
  const [productoStock, setProductoStock] = useState<Producto | null>(null)
  const [cantidadEntrada, setCantidadEntrada] = useState('')
  const [nuevoCostoEntrada, setNuevoCostoEntrada] = useState('')

  // Modal confirmación de eliminación
  const [productoEliminar, setProductoEliminar] = useState<Producto | null>(null)
  const [eliminando, setEliminando] = useState(false)

  // Modal nueva sucursal
  const [modalSucursal, setModalSucursal] = useState(false)
  const [nombreSucursal, setNombreSucursal] = useState('')
  const [direccionSucursal, setDireccionSucursal] = useState('')
  const [guardandoSucursal, setGuardandoSucursal] = useState(false)

  const codigoConsultandoRef = useRef<string | null>(null)

  useEffect(() => {
    if (sucursalId && sucursalId !== sucursalActual) {
      setSucursalActual(sucursalId)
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
    onCambiarSucursal?.(id)
  }

  const cargarDatos = useCallback(async () => {
    setCargando(true)
    setError(null)

    const [{ data: cats }, { data: prods, error: errProds }, { data: sucs }, { data: allInv }] =
      await Promise.all([
        supabase.from('categorias').select('*').order('nombre'),
        supabase.from('productos').select('*').eq('activo', true).order('nombre'),
        supabase.from('sucursales').select('*').eq('activa', true).order('creado_en'),
        supabase.from('inventario_sucursales').select('*'),
      ])

    if (errProds) setError(errProds.message)
    if (cats) setCategorias(cats)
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
    const mapaTotales: Record<string, number> = {}

    for (const row of (allInv as InventarioSucursalRow[]) ?? []) {
      const cant = Number(row.stock_actual) || 0
      mapaTotales[row.producto_id] = (mapaTotales[row.producto_id] || 0) + cant
      if (idEfectiva && row.sucursal_id === idEfectiva) {
        mapaSucursal[row.producto_id] = row
      }
    }

    setInvSucursal(mapaSucursal)
    setTotalesPorProducto(mapaTotales)
    setCargando(false)
  }, [sucursalId, sucursalActual, onCambiarSucursal])

  useEffect(() => {
    cargarDatos()
  }, [cargarDatos])

  const getStockSucursal = useCallback(
    (p: Producto) => {
      const fila = invSucursal[p.id]
      if (fila) return Number(fila.stock_actual) || 0
      return Number(p.stock_actual) || 0
    },
    [invSucursal]
  )

  const getMinimoSucursal = useCallback(
    (p: Producto) => {
      const fila = invSucursal[p.id]
      if (fila) return Number(fila.stock_minimo) || 0
      return Number(p.stock_minimo) || 0
    },
    [invSucursal]
  )

  const getStockTotal = useCallback(
    (p: Producto) => {
      if (totalesPorProducto[p.id] !== undefined) return totalesPorProducto[p.id]
      return getStockSucursal(p)
    },
    [totalesPorProducto, getStockSucursal]
  )

  const upsertStockSucursal = async (
    prodId: string,
    stockActualVal: number,
    stockMinimoVal: number
  ) => {
    if (!sucursalActual) return
    await supabase.from('inventario_sucursales').upsert(
      {
        sucursal_id: sucursalActual,
        producto_id: prodId,
        stock_actual: stockActualVal,
        stock_minimo: stockMinimoVal,
        actualizado_en: new Date().toISOString(),
      },
      { onConflict: 'sucursal_id,producto_id' }
    )
  }

  const buscarEnCatalogoGlobal = async (codigo: string): Promise<string | null> => {
    if (codigoConsultandoRef.current === codigo) return null
    codigoConsultandoRef.current = codigo

    try {
      const resFood = await fetch(
        `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(codigo)}.json`
      )
      if (resFood.ok) {
        const data = await resFood.json()
        if (data.status === 1 && data.product) {
          const p = data.product
          const nombreBase = p.product_name_es || p.product_name || ''
          const marca = p.brands ? p.brands.split(',')[0].trim() : ''
          const cantidad = p.quantity || ''
          const armado = [nombreBase, marca, cantidad].filter(Boolean).join(' - ')
          if (armado.trim()) return armado.trim()
        }
      }
    } catch {
      // Sin conexión o código no encontrado
    } finally {
      codigoConsultandoRef.current = null
    }
    return null
  }

  const manejarCodigoDetectado = useCallback(
    async (codigo: string) => {
      const limpio = codigo.trim()
      if (!limpio) return
      setError(null)

      const encontrado = productos.find(
        (p) => (p.codigo_barras ?? '').trim().toLowerCase() === limpio.toLowerCase()
      )

      if (encontrado) {
        setProductoStock(encontrado)
        setCantidadEntrada('')
        setNuevoCostoEntrada(String(encontrado.precio_costo))
        setMensaje(`Código ${limpio} encontrado: ${encontrado.nombre}`)
        return
      }

      if (!esAdmin) {
        setError(`Producto con código ${limpio} no registrado. Pide al Administrador agregarlo.`)
        return
      }

      setMensaje(`Buscando código ${limpio} en catálogo global...`)
      setForm({
        ...formInicial,
        codigo_barras: limpio,
        categoria_id: categorias[0]?.id ?? '',
      })
      setModalAbierto(true)

      const nombreSugerido = await buscarEnCatalogoGlobal(limpio)
      if (nombreSugerido) {
        setForm((prev) =>
          prev.codigo_barras === limpio && !prev.nombre.trim()
            ? { ...prev, nombre: nombreSugerido }
            : prev
        )
        setMensaje(`¡Producto identificado! Revisa el nombre y completa precio y stock.`)
      } else {
        setMensaje(`Código ${limpio} nuevo: escribe el nombre y precios para registrarlo.`)
      }
    },
    [productos, categorias, esAdmin]
  )

  useEffect(() => {
    if (ultimoCodigoEscaneado) {
      manejarCodigoDetectado(ultimoCodigoEscaneado)
    }
  }, [ultimoCodigoEscaneado, manejarCodigoDetectado])

  useEffect(() => {
    let buffer = ''
    let ultimoTiempo = Date.now()

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const escribiendoEnInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')

      const ahora = Date.now()
      if (ahora - ultimoTiempo > 120) buffer = ''
      ultimoTiempo = ahora

      if (e.key === 'Enter') {
        if (buffer.length >= 4 && !escribiendoEnInput) {
          e.preventDefault()
          const codigoCapturado = buffer
          buffer = ''
          manejarCodigoDetectado(codigoCapturado)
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
  }, [manejarCodigoDetectado])

  const abrirNuevoProducto = () => {
    setError(null)
    setForm({
      ...formInicial,
      categoria_id: categoriaFiltro || categorias[0]?.id || '',
    })
    setModalAbierto(true)
  }

  const abrirEditarProducto = (p: Producto) => {
    setError(null)
    setForm({
      id: p.id,
      codigo_barras: p.codigo_barras ?? '',
      nombre: p.nombre,
      categoria_id: p.categoria_id ?? '',
      precio_costo: String(p.precio_costo),
      precio_venta: String(p.precio_venta),
      stock_actual: String(getStockSucursal(p)),
      stock_minimo: String(getMinimoSucursal(p)),
      permite_decimales: p.permite_decimales,
      fecha_vencimiento: p.fecha_vencimiento ?? '',
    })
    setModalAbierto(true)
  }

  const guardarProducto = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!esAdmin) {
      setError('Solo el rol Administrador puede crear o editar productos.')
      return
    }
    setGuardando(true)
    setError(null)

    const stockSucVal = Number(form.stock_actual) || 0
    const minSucVal = Number(form.stock_minimo) || 0

    const payloadProducto = {
      codigo_barras: form.codigo_barras.trim() || null,
      nombre: form.nombre.trim(),
      categoria_id: form.categoria_id || null,
      precio_costo: Number(form.precio_costo) || 0,
      precio_venta: Number(form.precio_venta) || 0,
      stock_actual: stockSucVal,
      stock_minimo: minSucVal,
      permite_decimales: form.permite_decimales,
      fecha_vencimiento: form.fecha_vencimiento || null,
      actualizado_en: new Date().toISOString(),
    }

    if (form.id) {
      const { error: errUpd } = await supabase
        .from('productos')
        .update(payloadProducto)
        .eq('id', form.id)
      setGuardando(false)
      if (errUpd) {
        setError('Error al actualizar producto: ' + errUpd.message)
        return
      }
      await upsertStockSucursal(form.id, stockSucVal, minSucVal)
      setModalAbierto(false)
      setMensaje(`Producto "${payloadProducto.nombre}" actualizado en la sucursal.`)
      await cargarDatos()
      return
    }

    const { data: creado, error: errIns } = await supabase
      .from('productos')
      .insert(payloadProducto)
      .select()
      .single()

    setGuardando(false)

    if (errIns || !creado) {
      setError('Error al guardar producto: ' + (errIns?.message ?? 'desconocido'))
      return
    }

    // Crea registro en todas las sucursales: con stock ingresado en la activa y 0 en las demás
    if (sucursales.length > 0) {
      const filas = sucursales.map((s) => ({
        sucursal_id: s.id,
        producto_id: creado.id,
        stock_actual: s.id === sucursalActual ? stockSucVal : 0,
        stock_minimo: minSucVal,
      }))
      await supabase
        .from('inventario_sucursales')
        .upsert(filas, { onConflict: 'sucursal_id,producto_id' })
    }

    setModalAbierto(false)
    setMensaje(`Producto "${payloadProducto.nombre}" registrado sin duplicar catálogo.`)
    await cargarDatos()
  }

  const confirmarEliminarProducto = async () => {
    if (!productoEliminar || !esAdmin) return
    setEliminando(true)
    setError(null)

    const { error: errDel } = await supabase
      .from('productos')
      .update({
        activo: false,
        actualizado_en: new Date().toISOString(),
      })
      .eq('id', productoEliminar.id)

    setEliminando(false)

    if (errDel) {
      setError('No se pudo eliminar el producto: ' + errDel.message)
      return
    }

    const nombreEliminado = productoEliminar.nombre
    setProductoEliminar(null)
    setMensaje(`Producto "${nombreEliminado}" eliminado del catálogo activo.`)
    await cargarDatos()
  }

  const confirmarEntradaStock = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!productoStock) return
    const cant = Number(cantidadEntrada)
    if (!cant || cant <= 0) {
      setError('Ingresa una cantidad mayor a 0.')
      return
    }

    const { data: userData } = await supabase.auth.getUser()
    const userId = userData.user?.id ?? null
    const stockAnterior = getStockSucursal(productoStock)
    const stockNuevo = stockAnterior + cant
    const costoActualizado =
      nuevoCostoEntrada !== '' ? Number(nuevoCostoEntrada) : productoStock.precio_costo

    await upsertStockSucursal(productoStock.id, stockNuevo, getMinimoSucursal(productoStock))

    const { error: errUpdate } = await supabase
      .from('productos')
      .update({
        precio_costo: costoActualizado,
        stock_actual: stockNuevo,
        actualizado_en: new Date().toISOString(),
      })
      .eq('id', productoStock.id)

    if (errUpdate) {
      setError('No se pudo actualizar stock: ' + errUpdate.message)
      return
    }

    await supabase.from('movimientos_stock').insert({
      producto_id: productoStock.id,
      sucursal_id: sucursalActual || null,
      usuario_id: userId,
      tipo: 'entrada_compra',
      cantidad: cant,
      stock_anterior: stockAnterior,
      stock_nuevo: stockNuevo,
      motivo: 'Entrada rápida en sucursal',
    })

    setProductoStock(null)
    setMensaje(`+${cant} a "${productoStock.nombre}" en sucursal (Stock sucursal: ${stockNuevo})`)
    await cargarDatos()
  }

  const crearNuevaSucursal = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!esAdmin || !nombreSucursal.trim()) return
    setGuardandoSucursal(true)
    setError(null)

    const { data: nueva, error: errSuc } = await supabase
      .from('sucursales')
      .insert({
        nombre: nombreSucursal.trim(),
        direccion: direccionSucursal.trim() || null,
        activa: true,
      })
      .select()
      .single()

    setGuardandoSucursal(false)

    if (errSuc || !nueva) {
      setError('No se pudo crear sucursal: ' + (errSuc?.message ?? 'error'))
      return
    }

    // Inicializa productos existentes con stock 0 en la nueva sucursal
    if (productos.length > 0) {
      const filas = productos.map((p) => ({
        sucursal_id: nueva.id,
        producto_id: p.id,
        stock_actual: 0,
        stock_minimo: Number(p.stock_minimo) || 2,
      }))
      await supabase
        .from('inventario_sucursales')
        .upsert(filas, { onConflict: 'sucursal_id,producto_id' })
    }

    setNombreSucursal('')
    setDireccionSucursal('')
    setModalSucursal(false)
    seleccionarSucursal(nueva.id)
    setMensaje(`Sucursal "${nueva.nombre}" creada. Ya puedes asignar su stock.`)
    await cargarDatos()
  }

  const resumen = useMemo(() => {
    let bajos = 0
    let capitalSucursal = 0
    let unidadesTotales = 0
    for (const p of productos) {
      const stSuc = getStockSucursal(p)
      const stTot = getStockTotal(p)
      if (stSuc <= getMinimoSucursal(p)) bajos++
      capitalSucursal += stSuc * (Number(p.precio_costo) || 0)
      unidadesTotales += stTot
    }
    return {
      total: productos.length,
      bajos,
      capitalSucursal,
      unidadesTotales,
    }
  }, [productos, getStockSucursal, getStockTotal, getMinimoSucursal])

  const productosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return productos.filter((p) => {
      if (soloBajoStock && getStockSucursal(p) > getMinimoSucursal(p)) return false
      if (categoriaFiltro && p.categoria_id !== categoriaFiltro) return false
      if (!q) return true
      return (
        p.nombre.toLowerCase().includes(q) ||
        (p.codigo_barras ?? '').toLowerCase().includes(q)
      )
    })
  }, [productos, busqueda, categoriaFiltro, soloBajoStock, getStockSucursal, getMinimoSucursal])

  const nombreCategoria = (id: string | null) =>
    categorias.find((c) => c.id === id)?.nombre ?? 'Sin categoría'

  const margenPorcentaje = useMemo(() => {
    const costo = Number(form.precio_costo) || 0
    const venta = Number(form.precio_venta) || 0
    if (venta <= 0) return '0.0'
    return (((venta - costo) / venta) * 100).toFixed(1)
  }, [form.precio_costo, form.precio_venta])

  const escalaTexto = letraGrande ? 'text-base sm:text-lg' : 'text-sm'
  const escalaBoton = letraGrande ? 'py-3 px-4 text-sm sm:text-base' : 'py-2.5 px-3.5 text-xs'

  return (
    <div className={`space-y-4 ${escalaTexto}`}>
      {/* Selector de sucursal y tamaño de letra */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-emerald-400">
            <Store className="w-4 h-4" />
            Sucursal activa:
          </span>

          <select
            value={sucursalActual}
            onChange={(e) => seleccionarSucursal(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs sm:text-sm font-semibold text-slate-100 outline-none focus:border-emerald-500"
          >
            {sucursales.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </select>

          {esAdmin && (
            <button
              type="button"
              onClick={() => setModalSucursal(true)}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 text-xs sm:text-sm font-medium flex items-center gap-1.5 transition"
            >
              <Building2 className="w-4 h-4" />
              Nueva sucursal
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={toggleLetraGrande}
          className={`px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition ${
            letraGrande
              ? 'bg-emerald-600/20 border-emerald-500 text-emerald-300'
              : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
          }`}
        >
          <Type className="w-4 h-4" />
          {letraGrande ? 'Letra grande: ON' : 'Letra grande'}
        </button>
      </div>

      {/* Tarjetas de resumen rápido */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setSoloBajoStock(false)
            setCategoriaFiltro('')
          }}
          className="text-left bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-2xl p-4 transition"
        >
          <div className="flex items-center justify-between text-slate-400 text-xs sm:text-sm mb-1">
            <span>Catálogo único</span>
            <Boxes className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="text-2xl font-bold text-slate-100">{resumen.total}</p>
        </button>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-slate-400 text-xs sm:text-sm mb-1">
            <span>Stock total (todas)</span>
            <Store className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="text-2xl font-bold text-emerald-400">{resumen.unidadesTotales}</p>
        </div>

        <button
          type="button"
          onClick={() => setSoloBajoStock((v) => !v)}
          className={`text-left rounded-2xl p-4 border transition ${
            soloBajoStock
              ? 'bg-amber-500/15 border-amber-500/50'
              : 'bg-slate-900 border-slate-800 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between text-slate-400 text-xs sm:text-sm mb-1">
            <span>Bajo en sucursal</span>
            <AlertTriangle className="w-4 h-4 text-amber-400" />
          </div>
          <p className="text-2xl font-bold text-amber-300">{resumen.bajos}</p>
        </button>

        {esAdmin && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="flex items-center justify-between text-slate-400 text-xs sm:text-sm mb-1">
              <span>Costo en sucursal</span>
              <Wallet className="w-4 h-4 text-sky-400" />
            </div>
            <p className="text-2xl font-bold text-sky-300">
              Bs {resumen.capitalSucursal.toFixed(2)}
            </p>
          </div>
        )}
      </div>

      {/* Barra de búsqueda, filtros y acciones */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar producto por nombre o código..."
              className={`w-full pl-9 pr-8 rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 outline-none ${
                letraGrande ? 'py-3 text-base' : 'py-2.5 text-sm'
              }`}
            />
            {busqueda && (
              <button
                type="button"
                onClick={() => setBusqueda('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 md:w-48">
              <Filter className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={categoriaFiltro}
                onChange={(e) => setCategoriaFiltro(e.target.value)}
                className={`w-full pl-8 pr-3 rounded-xl bg-slate-950 border border-slate-700 outline-none focus:border-emerald-500 ${
                  letraGrande ? 'py-3 text-sm sm:text-base' : 'py-2.5 text-xs sm:text-sm'
                }`}
              >
                <option value="">Todas las categorías</option>
                {categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => onAbrirCamara(manejarCodigoDetectado)}
              className={`rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold flex items-center gap-1.5 shrink-0 transition ${escalaBoton}`}
            >
              <Camera className="w-4 h-4" />
              <span>Escanear</span>
            </button>

            {esAdmin && (
              <button
                type="button"
                onClick={abrirNuevoProducto}
                className={`rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1.5 shrink-0 transition ${escalaBoton}`}
              >
                <Plus className="w-4 h-4" />
                <span>Nuevo</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-slate-400 pt-1 border-t border-slate-800/80">
          <span className="flex items-center gap-1.5">
            <ScanBarcode className="w-4 h-4 text-emerald-400 shrink-0" />
            Escanea un código para sumar stock en esta sucursal o registrar un producto nuevo.
          </span>
          <span className="font-medium text-slate-300">
            {productosFiltrados.length} de {productos.length} productos
          </span>
        </div>
      </div>

      {mensaje && (
        <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            {mensaje}
          </span>
          <button onClick={() => setMensaje(null)} className="text-emerald-200 hover:text-white">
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

      {/* Vista Móvil / Letra Grande: Tarjetas táctiles */}
      <div className={`grid grid-cols-1 gap-3 ${letraGrande ? '' : 'md:hidden'}`}>
        {cargando ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center text-slate-400">
            Cargando inventario...
          </div>
        ) : productosFiltrados.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center text-slate-400">
            No se encontraron productos con ese filtro.
          </div>
        ) : (
          productosFiltrados.map((p) => {
            const stockSuc = getStockSucursal(p)
            const stockTot = getStockTotal(p)
            const bajo = stockSuc <= getMinimoSucursal(p)
            return (
              <div
                key={p.id}
                className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className={`font-bold text-slate-100 ${letraGrande ? 'text-lg' : 'text-base'}`}>
                      {p.nombre}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                      {nombreCategoria(p.categoria_id)} •{' '}
                      <span className="font-mono">{p.codigo_barras ?? 'Sin código'}</span>
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs sm:text-sm font-bold ${
                        bajo
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          : 'bg-emerald-500/15 text-emerald-300'
                      }`}
                    >
                      {bajo && <AlertTriangle className="w-3.5 h-3.5" />}
                      Sucursal: {stockSuc}
                    </span>
                    <p className="text-xs text-slate-400 mt-1">Total: {stockTot}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-800/80">
                  <div className="space-x-3">
                    {esAdmin && (
                      <span className="text-xs sm:text-sm text-slate-400">
                        Costo: <b className="text-slate-200">Bs {Number(p.precio_costo).toFixed(2)}</b>
                      </span>
                    )}
                    <span className="text-xs sm:text-sm text-slate-400">
                      Venta:{' '}
                      <b className={`text-emerald-400 ${letraGrande ? 'text-lg' : 'text-base'}`}>
                        Bs {Number(p.precio_venta).toFixed(2)}
                      </b>
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setProductoStock(p)
                        setCantidadEntrada('')
                        setNuevoCostoEntrada(String(p.precio_costo))
                      }}
                      className={`rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 font-semibold flex items-center gap-1.5 ${escalaBoton}`}
                    >
                      <PackagePlus className="w-4 h-4" />
                      + Stock
                    </button>
                    {esAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => abrirEditarProducto(p)}
                          aria-label="Editar"
                          className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setProductoEliminar(p)}
                          aria-label="Eliminar"
                          className="p-2.5 rounded-xl bg-slate-800 hover:bg-red-500/20 text-red-400"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Vista Escritorio (cuando no está activada letra grande) */}
      {!letraGrande && (
        <div className="hidden md:block bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-950/70 text-slate-400 border-b border-slate-800 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3.5">Producto</th>
                  <th className="px-4 py-3.5">Código</th>
                  <th className="px-4 py-3.5">Categoría</th>
                  {esAdmin && <th className="px-4 py-3.5 text-right">Costo (Bs)</th>}
                  <th className="px-4 py-3.5 text-right">Venta (Bs)</th>
                  <th className="px-4 py-3.5 text-right">Stock Sucursal</th>
                  <th className="px-4 py-3.5 text-right">Stock Total</th>
                  <th className="px-4 py-3.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {cargando ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                      Cargando inventario...
                    </td>
                  </tr>
                ) : productosFiltrados.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                      No hay productos que coincidan con la búsqueda.
                    </td>
                  </tr>
                ) : (
                  productosFiltrados.map((p) => {
                    const stockSuc = getStockSucursal(p)
                    const stockTot = getStockTotal(p)
                    const bajo = stockSuc <= getMinimoSucursal(p)
                    return (
                      <tr key={p.id} className="hover:bg-slate-800/40 transition">
                        <td className="px-4 py-3 font-medium text-slate-100">{p.nombre}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-400">
                          {p.codigo_barras ?? '—'}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-300">
                          {nombreCategoria(p.categoria_id)}
                        </td>
                        {esAdmin && (
                          <td className="px-4 py-3 text-right text-slate-400">
                            {Number(p.precio_costo).toFixed(2)}
                          </td>
                        )}
                        <td className="px-4 py-3 text-right font-semibold text-emerald-400">
                          {Number(p.precio_venta).toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                              bajo
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                : 'bg-emerald-500/15 text-emerald-300'
                            }`}
                          >
                            {bajo && <AlertTriangle className="w-3 h-3" />}
                            {stockSuc}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-slate-200">
                          {stockTot}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setProductoStock(p)
                                setCantidadEntrada('')
                                setNuevoCostoEntrada(String(p.precio_costo))
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600/15 hover:bg-emerald-600/30 text-emerald-300 text-xs font-medium flex items-center gap-1 transition"
                            >
                              <PackagePlus className="w-3.5 h-3.5" />
                              <span>Stock</span>
                            </button>
                            {esAdmin && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => abrirEditarProducto(p)}
                                  title="Editar producto"
                                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-sky-500/20 text-sky-300 transition"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setProductoEliminar(p)}
                                  title="Eliminar producto"
                                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-red-500/20 text-red-400 transition"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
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

      {/* Modal Crear / Editar Producto */}
      {modalAbierto && (
        <div className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={guardarProducto}
            className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl my-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="font-bold text-lg">
                {form.id ? 'Editar producto' : 'Registrar producto (1 vez para todas las tiendas)'}
              </h2>
              <button
                type="button"
                onClick={() => setModalAbierto(false)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Código de barras</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={form.codigo_barras}
                    onChange={(e) => setForm({ ...form, codigo_barras: e.target.value })}
                    placeholder="Ej. 7771234567890"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onAbrirCamara((cod) => setForm((prev) => ({ ...prev, codigo_barras: cod })))
                    }
                    className="px-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white"
                  >
                    <Camera className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Categoría</label>
                <select
                  value={form.categoria_id}
                  onChange={(e) => setForm({ ...form, categoria_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm outline-none focus:border-emerald-500"
                >
                  <option value="">Sin categoría</option>
                  {categorias.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Nombre del producto *</label>
              <input
                type="text"
                required
                value={form.nombre}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                placeholder="Ej. Coca Cola 2L / Arroz por kg"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm outline-none focus:border-emerald-500"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Precio costo (Bs)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.precio_costo}
                  onChange={(e) => setForm({ ...form, precio_costo: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Precio venta (Bs) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={form.precio_venta}
                  onChange={(e) => setForm({ ...form, precio_venta: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm outline-none focus:border-emerald-500"
                />
              </div>

              <div className="col-span-2 sm:col-span-1 flex flex-col justify-end">
                <div className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs">
                  <span className="text-slate-400">Margen: </span>
                  <span className="font-bold text-emerald-400">{margenPorcentaje}%</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Stock en sucursal</label>
                <input
                  type="number"
                  step={form.permite_decimales ? '0.001' : '1'}
                  min="0"
                  value={form.stock_actual}
                  onChange={(e) => setForm({ ...form, stock_actual: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Stock mínimo</label>
                <input
                  type="number"
                  step={form.permite_decimales ? '0.001' : '1'}
                  min="0"
                  value={form.stock_minimo}
                  onChange={(e) => setForm({ ...form, stock_minimo: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm outline-none focus:border-emerald-500"
                />
              </div>

              <div className="col-span-2 sm:col-span-1">
                <label className="block text-xs text-slate-400 mb-1">Vencimiento</label>
                <input
                  type="date"
                  value={form.fecha_vencimiento}
                  onChange={(e) => setForm({ ...form, fecha_vencimiento: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-300 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={form.permite_decimales}
                onChange={(e) => setForm({ ...form, permite_decimales: e.target.checked })}
                className="rounded accent-emerald-500"
              />
              Permitir cantidades decimales (para venta por kg o gramos)
            </label>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setModalAbierto(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardando}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-semibold text-sm disabled:opacity-50"
              >
                {guardando ? 'Guardando...' : form.id ? 'Guardar cambios' : 'Guardar producto'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Entrada Rápida de Mercadería */}
      {productoStock && (
        <div className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={confirmarEntradaStock}
            className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Entrada en sucursal</h3>
              <button type="button" onClick={() => setProductoStock(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs sm:text-sm space-y-1">
              <p className="font-semibold text-slate-100">{productoStock.nombre}</p>
              <p className="text-slate-400">
                Stock sucursal:{' '}
                <span className="text-emerald-400 font-bold">{getStockSucursal(productoStock)}</span>{' '}
                • Total: <span className="text-slate-200 font-bold">{getStockTotal(productoStock)}</span>
              </p>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Cantidad a sumar *</label>
              <input
                type="number"
                step={productoStock.permite_decimales ? '0.001' : '1'}
                min="0.001"
                required
                autoFocus
                value={cantidadEntrada}
                onChange={(e) => setCantidadEntrada(e.target.value)}
                placeholder="Ej. 12"
                className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-base outline-none focus:border-emerald-500"
              />
            </div>

            {esAdmin && (
              <div>
                <label className="block text-xs text-slate-400 mb-1">Precio costo unitario (Bs)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={nuevoCostoEntrada}
                  onChange={(e) => setNuevoCostoEntrada(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm outline-none focus:border-emerald-500"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setProductoStock(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs sm:text-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-semibold text-xs sm:text-sm"
              >
                Sumar stock
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Confirmación de Eliminación */}
      {productoEliminar && (
        <div className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-900 border border-red-500/40 rounded-2xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-red-400">
              <div className="p-2 rounded-xl bg-red-500/15">
                <Trash2 className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-base text-slate-100">Eliminar producto</h3>
            </div>

            <p className="text-sm text-slate-300">
              ¿Seguro que deseas eliminar{' '}
              <span className="font-semibold text-white">"{productoEliminar.nombre}"</span> del
              inventario?
            </p>
            <p className="text-xs text-slate-400">
              Se desactivará del catálogo y de las ventas, manteniendo su historial.
            </p>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setProductoEliminar(null)}
                disabled={eliminando}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmarEliminarProducto}
                disabled={eliminando}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold text-xs disabled:opacity-50"
              >
                {eliminando ? 'Eliminando...' : 'Sí, eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Nueva Sucursal */}
      {modalSucursal && (
        <div className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={crearNuevaSucursal}
            className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Agregar sucursal</h3>
              <button type="button" onClick={() => setModalSucursal(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Nombre de la sucursal *</label>
              <input
                type="text"
                required
                autoFocus
                value={nombreSucursal}
                onChange={(e) => setNombreSucursal(e.target.value)}
                placeholder="Ej. Mamá Chela 2 - Sopocachi"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Dirección / Referencia</label>
              <input
                type="text"
                value={direccionSucursal}
                onChange={(e) => setDireccionSucursal(e.target.value)}
                placeholder="Opcional"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm outline-none focus:border-emerald-500"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalSucursal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardandoSucursal}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-semibold text-xs disabled:opacity-50"
              >
                {guardandoSucursal ? 'Creando...' : 'Crear sucursal'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}