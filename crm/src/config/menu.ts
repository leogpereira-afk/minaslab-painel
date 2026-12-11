// Menu do CRM. Também usado em Configurações > Acessos para escolher as telas de cada pessoa.
import { ClipboardCheck, PackageCheck, BarChart3, BrainCircuit, CalendarDays, ClipboardList, Columns3, FileText, FlaskConical, Gavel, Handshake, History, Import, LayoutDashboard, Layers3, Mail, MapPinned, Repeat2, Settings, ShieldCheck, Smile, Users, ListTodo, Truck, UserX, Gauge } from 'lucide-react'
import type { PermissionCode } from '../contexts/AuthContext'

export type MenuItem = readonly [string, string, typeof LayoutDashboard, PermissionCode[]]
export type MenuGroup = readonly [string, MenuItem[]]
export const dashboard: MenuItem = ['Dashboard','/dashboard',LayoutDashboard,['crm.read','operational.read']]
export const groups: MenuGroup[] = [
 ['Comercial',[[ 'Atendimentos','/atendimentos',ClipboardList,['crm.read']],[ 'E-mail','/email',Mail,['crm.read']],[ 'Oportunidades','/oportunidades',Handshake,['crm.read']],[ 'Pipeline','/pipeline',Columns3,['crm.read']],[ 'Propostas','/propostas',FileText,['crm.read']],[ 'Clientes','/clientes',Users,['crm.read']]]],
 ['Operação',[[ 'Contratos','/contratos',FileText,['operational.read']],[ 'Ordens de Serviço','/ordens-servico',FlaskConical,['operational.read']],[ 'Coletas','/coletas',MapPinned,['crm.read']],[ 'Minhas coletas','/minhas-coletas',ClipboardCheck,['crm.read']],[ 'Agenda','/agenda',CalendarDays,['crm.read']]]],
 ['Pós-venda',[[ 'Visão Geral','/pos-venda/visao-geral',BarChart3,['crm.read','operational.read']],[ 'Clientes Recorrentes','/pos-venda/clientes-recorrentes',Repeat2,['crm.read','operational.read']],[ 'Calendário','/pos-venda/calendario',CalendarDays,['crm.read']],[ 'Acompanhamentos','/pos-venda/acompanhamentos',ListTodo,['crm.read','operational.read']],[ 'Pesquisa de satisfação','/pos-venda/satisfacao',ClipboardList,['crm.read','operational.read']],[ 'Satisfação (NPS)','/pos-venda/nps',Smile,['crm.read']],[ 'Histórico','/pos-venda/historico',History,['crm.read','operational.read']]]],
 ['Gestão',[[ 'Painel da diretoria','/painel-diretoria',Gauge,['crm.read','operational.read']],[ 'Licitações','/licitacoes',Gavel,['crm.read']],[ 'Acompanhamento de Provedores','/provedores',Truck,['crm.read','operational.read']],[ 'Controle de Kits','/kits',PackageCheck,['crm.read','operational.read']],[ 'Tarefas','/tarefas',ListTodo,['crm.read']],[ 'Inteligência','/inteligencia',BrainCircuit,['crm.read']]]],
 ['Análises',[[ 'Amostras e Parâmetros','/amostras-parametros',FlaskConical,['operational.read']],[ 'Relatórios','/relatorios',BarChart3,['crm.read','operational.read']]]],
 ['Cadastros',[[ 'Catálogo','/catalogo',Layers3,['crm.read','operational.read']],[ 'Pendências do cadastro','/pendencias-cadastro',UserX,['crm.read']],[ 'Importações','/importacoes',Import,['imports.manage']]]],
 ['Administração',[[ 'Acessos e Configurações','/configuracoes',Settings,['admin.manage']],[ 'Auditoria','/auditoria',ShieldCheck,['audit.read']]]],
]

