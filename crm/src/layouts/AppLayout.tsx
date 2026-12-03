import { useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { useAuth } from '../hooks/useAuth'

// Telas escondidas para a pessoa (Configurações > Acessos) também não abrem pelo link direto.
function telaOculta(pathname: string, ocultas: string[]) {
  return ocultas.some(t => pathname === t || pathname.startsWith(`${t}/`))
}

export function AppLayout() {
  const [open, setOpen] = useState(false)
  const { profile } = useAuth()
  const { pathname } = useLocation()
  const ocultas = profile?.telas_ocultas ?? []
  if (telaOculta(pathname, ocultas) && pathname !== '/meu-perfil') {
    const destino = telaOculta('/dashboard', ocultas) ? '/meu-perfil' : '/dashboard'
    return <Navigate to={destino} replace />
  }
  return <div className="min-h-screen bg-slate-50">
    <Sidebar open={open} onClose={()=>setOpen(value=>!value)}/>
    <main className="p-4 sm:p-5 lg:p-8"><Outlet/></main>
  </div>
}
