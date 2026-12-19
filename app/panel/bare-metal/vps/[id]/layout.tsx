import { ServiceFrame } from '@/components/panel/baremetal/Detail';

// /panel/bare-metal/vps/[id]/ · marco de la ficha (cabecera, estado y pestañas). Pasa el guarda de propiedad; cada página
// lo vuelve a pasar por su cuenta (el layout no protege a las páginas).
export default function Layout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  return <ServiceFrame route="vps" params={params}>{children}</ServiceFrame>;
}
