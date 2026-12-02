import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import type { Perfil } from './types/database'
import { InventarioView } from './components/InventarioView'
import { PosView } from './components/PosView'
import { AdminPanelView, type SeccionAdmin } from './components/AdminPanelView'
import { CamaraScanner } from './components/CamaraScanner'
import {
  Store,
  LogIn,
  LogOut,
  ShieldCheck,
  Package,
  ShoppingCart,
  LayoutDashboard,
  Receipt,
  Wallet,
  ArrowLeftRight,
  FileSpreadsheet,
} from 'lucide-react'

type ModuloTop =
  | 'escritorio'
  | 'pos'
  | 'inventario'
  | 'ventas'
  | 'cajas'
  | 'transferencias'
  | 'reportes'

const STORAGE_SUCURSAL_KEY = 'mamachela2_sucursal_activa'

export default function App() {
  const [perfil, setPerfil] = useState<Perfil | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [modulo, setModulo] = useState<ModuloTop>('pos')
  const [todasLasSedes, setTodasLasSedes] = useState(false)

  const [sucursalId, setSucursalId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_SUCURSAL_KEY)
    } catch {
      return null
    }
  })

  const [callbackCamara, setCallbackCamara] = useState<((codigo: string) => void) | null>(null)
  const [ultimoCodigoEscaneado, setUltimoCodigoEscaneado] = useState<string | null>(null)

  const manejarCambiarSucursal = (id: string) => {
    setSucursalId(id)
    try {
      localStorage.setItem(STORAGE_SUCURSAL_KEY, id)
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }

  const cargarPerfil = async (userId: string) => {
    const { data: perfilData, error: perfilError } = await supabase
      .from('perfiles')
      .select('*')
      .eq('id', userId)
      .single()

    if (perfilError) {
      setError('No se pudo cargar el perfil: ' + perfilError.message)
      return
    }
    setPerfil(perfilData)
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        cargarPerfil(session.user.id).finally(() => setCargando(false))
      } else {
        setCargando(false)
      }
    })

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        cargarPerfil(session.user.id)
      } else {
        setPerfil(null)
      }
    })

    return () => listener.subscription.unsubscribe()
  }, [])

  const iniciarSesion = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setError('Credenciales incorrectas: ' + error.message)
  }

  const cerrarSesion = async () => {
    await supabase.auth.signOut()
  }

  if (cargando) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-200 flex items-center justify-center">
        Cargando Mamá Chela 2...
      </div>
    )
  }

  if (!perfil) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <form
          onSubmit={iniciarSesion}
          className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl"
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-emerald-500/15 text-emerald-400 rounded-xl">
              <Store className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold">Mamá Chela 2</h1>
              <p className="text-xs text-slate-400">Sistema POS e Inventario</p>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-500/15 border border-red-500/40 text-red-300 text-sm">
              {error}
            </div>
          )}

          <div>
            <label className="block text-sm text-slate-300 mb-1">Correo</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="lisandro@gmail.com"
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-emerald-500 outline-none"
            />
          </div>

          <div>
            <label className="block text-sm text-slate-300 mb-1">Contraseña</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-emerald-500 outline-none"
            />
          </div>

          <button
            type="submit"
            className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold flex items-center justify-center gap-2 transition"
          >
            <LogIn className="w-4 h-4" />
            Ingresar al sistema
          </button>
        </form>
      </div>
    )
  }

  const esAdmin = perfil.rol === 'admin'
  const esSeccionAdmin =
    modulo === 'escritorio' ||
    modulo === 'ventas' ||
    modulo === 'cajas' ||
    modulo === 'transferencias' ||
    modulo === 'reportes'

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-20 sm:pb-8">
      <header className="sticky top-0 z-30 bg-slate-900/95 backdrop-blur border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
              <Store className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-bold text-base sm:text-lg leading-tight">Mamá Chela 2</h1>
              <p className="text-[11px] sm:text-xs text-slate-400 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate max-w-[130px] sm:max-w-none">{perfil.nombre}</span>
                <span>•</span>
                <span className="uppercase font-semibold text-emerald-400">{perfil.rol}</span>
              </p>
            </div>
          </div>

          <nav className="hidden lg:flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
            {esAdmin && (
              <button
                type="button"
                onClick={() => setModulo('escritorio')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                  modulo === 'escritorio'
                    ? 'bg-indigo-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <LayoutDashboard className="w-3.5 h-3.5" />
                Escritorio
              </button>
            )}

            <button
              type="button"
              onClick={() => setModulo('pos')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                modulo === 'pos'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              Caja / Ventas
            </button>

            <button
              type="button"
              onClick={() => setModulo('inventario')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                modulo === 'inventario'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              Inventario
            </button>

            {esAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => setModulo('ventas')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                    modulo === 'ventas'
                      ? 'bg-indigo-600 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Receipt className="w-3.5 h-3.5" />
                  Ventas
                </button>

                <button
                  type="button"
                  onClick={() => setModulo('cajas')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                    modulo === 'cajas'
                      ? 'bg-indigo-600 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Wallet className="w-3.5 h-3.5" />
                  Cajas
                </button>

                <button
                  type="button"
                  onClick={() => setModulo('transferencias')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                    modulo === 'transferencias'
                      ? 'bg-indigo-600 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  Transferencias
                </button>

                <button
                  type="button"
                  onClick={() => setModulo('reportes')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                    modulo === 'reportes'
                      ? 'bg-indigo-600 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Reportes
                </button>
              </>
            )}
          </nav>

          <button
            type="button"
            onClick={cerrarSesion}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs flex items-center gap-1.5 transition"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Salir</span>
          </button>
        </div>

        {/* Barra de pestañas en tablets / pantallas medianas */}
        <div className="hidden sm:flex lg:hidden border-t border-slate-800/80 px-4 py-2 gap-1.5 overflow-x-auto bg-slate-950/60">
          {esAdmin && (
            <button
              type="button"
              onClick={() => setModulo('escritorio')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                modulo === 'escritorio'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-900 text-slate-400'
              }`}
            >
              Escritorio
            </button>
          )}
          <button
            type="button"
            onClick={() => setModulo('pos')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
              modulo === 'pos' ? 'bg-emerald-600 text-white' : 'bg-slate-900 text-slate-400'
            }`}
          >
            Caja / Ventas
          </button>
          <button
            type="button"
            onClick={() => setModulo('inventario')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
              modulo === 'inventario'
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-900 text-slate-400'
            }`}
          >
            Inventario
          </button>
          {esAdmin && (
            <>
              <button
                type="button"
                onClick={() => setModulo('ventas')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                  modulo === 'ventas'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-900 text-slate-400'
                }`}
              >
                Ventas
              </button>
              <button
                type="button"
                onClick={() => setModulo('cajas')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                  modulo === 'cajas'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-900 text-slate-400'
                }`}
              >
                Cajas
              </button>
              <button
                type="button"
                onClick={() => setModulo('transferencias')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                  modulo === 'transferencias'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-900 text-slate-400'
                }`}
              >
                Transferencias
              </button>
              <button
                type="button"
                onClick={() => setModulo('reportes')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                  modulo === 'reportes'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-900 text-slate-400'
                }`}
              >
                Reportes
              </button>
            </>
          )}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 pt-5">
        {modulo === 'inventario' ? (
          <InventarioView
            esAdmin={esAdmin}
            onAbrirCamara={(fn) => setCallbackCamara(() => fn)}
            ultimoCodigoEscaneado={ultimoCodigoEscaneado}
            sucursalId={sucursalId}
            onCambiarSucursal={manejarCambiarSucursal}
          />
        ) : esAdmin && esSeccionAdmin ? (
          <AdminPanelView
            seccion={modulo as SeccionAdmin}
            onCambiarSeccion={(sec) => setModulo(sec)}
            sucursalId={sucursalId}
            todasLasSedes={todasLasSedes}
            onCambiarAlcanceSedes={setTodasLasSedes}
          />
        ) : (
          <PosView
            esAdmin={esAdmin}
            onAbrirCamara={(fn) => setCallbackCamara(() => fn)}
            sucursalId={sucursalId}
            onCambiarSucursal={manejarCambiarSucursal}
          />
        )}
      </main>

      <nav className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-slate-900/95 backdrop-blur border-t border-slate-800 grid grid-cols-3">
        <button
          type="button"
          onClick={() => setModulo('pos')}
          className={`py-2.5 flex flex-col items-center gap-1 text-xs font-medium ${
            modulo === 'pos' ? 'text-emerald-400' : 'text-slate-400'
          }`}
        >
          <ShoppingCart className="w-4 h-4" />
          Caja
        </button>
        <button
          type="button"
          onClick={() => setModulo('inventario')}
          className={`py-2.5 flex flex-col items-center gap-1 text-xs font-medium ${
            modulo === 'inventario' ? 'text-emerald-400' : 'text-slate-400'
          }`}
        >
          <Package className="w-4 h-4" />
          Inventario
        </button>
        <button
          type="button"
          onClick={() => setModulo(esAdmin ? 'escritorio' : 'pos')}
          className={`py-2.5 flex flex-col items-center gap-1 text-xs font-medium ${
            esSeccionAdmin ? 'text-indigo-400' : 'text-slate-400'
          }`}
        >
          <LayoutDashboard className="w-4 h-4" />
          {esAdmin ? 'Panel' : 'Ventas'}
        </button>
      </nav>

      {callbackCamara && (
        <CamaraScanner
          onDetectado={(codigo) => {
            callbackCamara(codigo)
            setUltimoCodigoEscaneado(codigo)
            setCallbackCamara(null)
          }}
          onCerrar={() => setCallbackCamara(null)}
        />
      )}
    </div>
  )
}