import { supabase } from './supabase'

const COLA_OFFLINE_KEY = 'mamachela2_cola_ventas_offline_v1'

export interface VentaOfflinePendiente {
  localId: string
  creadoEn: string
  ventaPayload: Record<string, unknown>
  detallesPayload: Array<{
    producto_id: string
    cantidad: number
    precio_unitario: number
    subtotal: number
  }>
  itemsStock: Array<{
    producto_id: string
    sucursal_id: string | null
    cantidad: number
    motivo: string
  }>
}

export function leerColaOffline(): VentaOfflinePendiente[] {
  try {
    const raw = localStorage.getItem(COLA_OFFLINE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function guardarEnColaOffline(item: VentaOfflinePendiente): void {
  const actual = leerColaOffline()
  actual.push(item)
  try {
    localStorage.setItem(COLA_OFFLINE_KEY, JSON.stringify(actual))
  } catch {
    // Ignorar errores de cuota
  }
}

export function reemplazarColaOffline(items: VentaOfflinePendiente[]): void {
  try {
    localStorage.setItem(COLA_OFFLINE_KEY, JSON.stringify(items))
  } catch {
    // Ignorar errores de cuota
  }
}

/**
 * Sincroniza `inventario_sucursales` y mantiene `productos.stock_actual`
 * alineado con el stock total centralizado del producto.
 */
export async function sincronizarStockSucursalYTotal(params: {
  productoId: string
  sucursalId: string | null
  nuevoStockSucursal: number
  stockMinimoSucursal?: number
}): Promise<{ ok: boolean; error?: string }> {
  const { productoId, sucursalId, nuevoStockSucursal, stockMinimoSucursal = 2 } = params
  const stockSanitizado = Math.max(0, Number(nuevoStockSucursal) || 0)

  if (sucursalId) {
    const { error: errUpsert } = await supabase.from('inventario_sucursales').upsert(
      {
        sucursal_id: sucursalId,
        producto_id: productoId,
        stock_actual: stockSanitizado,
        stock_minimo: Math.max(0, Number(stockMinimoSucursal) || 0),
        actualizado_en: new Date().toISOString(),
      },
      { onConflict: 'sucursal_id,producto_id' }
    )
    if (errUpsert) return { ok: false, error: errUpsert.message }
  }

  const { data: filas } = await supabase
    .from('inventario_sucursales')
    .select('stock_actual')
    .eq('producto_id', productoId)

  const totalCentralizado =
    filas && filas.length > 0
      ? filas.reduce((acc, f) => acc + (Number(f.stock_actual) || 0), 0)
      : stockSanitizado

  const { error: errProd } = await supabase
    .from('productos')
    .update({
      stock_actual: totalCentralizado,
      actualizado_en: new Date().toISOString(),
    })
    .eq('id', productoId)

  if (errProd) return { ok: false, error: errProd.message }
  return { ok: true }
}

export async function sincronizarVentasOffline(): Promise<{
  sincronizadas: number
  pendientes: number
}> {
  const cola = leerColaOffline()
  if (cola.length === 0) return { sincronizadas: 0, pendientes: 0 }

  const restantes: VentaOfflinePendiente[] = []
  let sincronizadas = 0

  const { data: userData } = await supabase.auth.getUser()
  const userId = userData.user?.id ?? null

  for (const pend of cola) {
    try {
      const { data: ventaCreada, error: errVenta } = await supabase
        .from('ventas')
        .insert({ ...pend.ventaPayload, usuario_id: userId })
        .select()
        .single()

      if (errVenta || !ventaCreada) {
        restantes.push(pend)
        continue
      }

      if (pend.detallesPayload.length > 0) {
        await supabase.from('venta_detalles').insert(
          pend.detallesPayload.map((d) => ({
            ...d,
            venta_id: ventaCreada.id,
          }))
        )
      }

      for (const stItem of pend.itemsStock) {
        let stockAnt = 0
        if (stItem.sucursal_id) {
          const { data: fila } = await supabase
            .from('inventario_sucursales')
            .select('stock_actual, stock_minimo')
            .eq('sucursal_id', stItem.sucursal_id)
            .eq('producto_id', stItem.producto_id)
            .maybeSingle()

          stockAnt = Number(fila?.stock_actual) || 0
          const stockNuevo = Math.max(0, stockAnt - Number(stItem.cantidad))
          await sincronizarStockSucursalYTotal({
            productoId: stItem.producto_id,
            sucursalId: stItem.sucursal_id,
            nuevoStockSucursal: stockNuevo,
            stockMinimoSucursal: Number(fila?.stock_minimo) || 2,
          })

          await supabase.from('movimientos_stock').insert({
            producto_id: stItem.producto_id,
            sucursal_id: stItem.sucursal_id,
            usuario_id: userId,
            tipo: 'salida_venta',
            cantidad: stItem.cantidad,
            stock_anterior: stockAnt,
            stock_nuevo: stockNuevo,
            motivo: `${stItem.motivo} (Sync offline)`,
          })
        }
      }

      sincronizadas++
    } catch {
      restantes.push(pend)
    }
  }

  reemplazarColaOffline(restantes)
  return { sincronizadas, pendientes: restantes.length }
}