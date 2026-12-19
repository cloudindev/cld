import { ButtonLink, EmptyState, Card } from '@/components/panel/ui';

// 404 dentro del panel: también lo que no es del cliente (los guardas de propiedad no dicen si existe).
export default function PanelNotFound() {
  return (
    <Card>
      <EmptyState
        heading
        title="No encontramos esta página"
        text="Puede que la dirección no sea correcta o que este elemento no pertenezca a tu cuenta."
        action={<ButtonLink href="/panel/">Volver al resumen</ButtonLink>}
      />
    </Card>
  );
}
