# Wealth — web app de finanzas personales (PWA para iPhone)

Gastos, presupuesto con ahorro residual, ritmo y proyección de gasto, recurrentes (con detección automática y calendario), reglas de movimientos, patrimonio neto y metas.

- **Datos locales:** todo se guarda en el dispositivo (IndexedDB). No hay backend ni cuentas.
- **Primer arranque:** carga datos de ejemplo ficticios. Para empezar con tus propios datos, ve a *Más → Ajustes y datos → Borrar todos los datos*.

## Conexión con Supabase
Si `.env.local` define `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`, la app pide iniciar sesión y usa el proyecto **Wealth** de Supabase en lugar de los datos locales.

- **Solo lectura:** `transactions`, `categories`, `accounts`, `budgets` y `categorization_rules`. Wealth no las modifica, así que el importador existente sigue funcionando igual. Sin las variables de entorno, la app vuelve al modo local.
- **Lectura y escritura** (propias de Wealth, con RLS por usuario): `wealth_settings`, `wealth_recurring`, `wealth_dismissed_recurring`, `wealth_goals`, `wealth_budget_targets` y `wealth_networth_snapshots`.
- **Conversión de moneda:** los movimientos en USD se convierten a PEN con un tipo de cambio fijo que se edita en *Ajustes*.
- **Pago de tarjeta:** la categoría "Pago Tarjeta" se trata como transferencia, porque las compras ya cuentan en la tarjeta.
- **Saldos de cuentas:** se calculan como `initial_balance` + los movimientos de cada cuenta.

## Desarrollo
```bash
npm install
npm run dev        # http://localhost:5173 (también expuesto en la red local)
npm test           # pruebas de reglas de negocio y mapeo de Supabase
npm run build      # genera dist/
npm run preview    # sirve dist/ en http://localhost:4173
npm run icons      # regenera los PNG del ícono
```

## Instalar en el iPhone 17
El modo offline y la instalación como app requieren **HTTPS**. Cada push a `main` publica la app en https://rjsosat.github.io/Wealth/ con GitHub Actions.

1. Abre la URL en **Safari**.
2. Toca **Compartir → Añadir a pantalla de inicio**.
3. Abre *Wealth* desde el ícono. Se abre a pantalla completa, sin barra de Safari, y respeta la Dynamic Island y el indicador de inicio.

Para una prueba rápida en la misma red Wi-Fi: `npm run dev` y abre `http://<IP-de-tu-PC>:5173` en el iPhone. Funciona, pero sin modo offline, porque el service worker exige HTTPS.

> **Copias de seguridad:** Safari puede borrar los datos de sitios que no usas en varias semanas, y las apps instaladas en la pantalla de inicio están más protegidas. Exporta una copia desde *Ajustes → Exportar todo (JSON)* de vez en cuando.

## Estructura
```
src/
  model.ts            tipos (montos en centavos enteros)
  lib/                fechas y dinero
  logic/              reglas de negocio puras + pruebas (spec §5)
    budget.ts         §5.1 presupuesto y ahorro residual
    pace.ts           §5.2/§5.5 límite, proyección, estado, disponible
    spending.ts       §5.3 gasto por categoría / top 3
    rules.ts          §5.4 reglas de movimientos
    recurring.ts      §5.6 frecuencias, próximas fechas, detección
    goals.ts          §5.7–5.9 metas, patrimonio, división
    csv.ts            §5.10 importación CSV
  store/              estado, IndexedDB, datos de ejemplo
  screens/            pantallas P1–P11
  ui/                 componentes, gráficos SVG, navegación
public/               manifest, service worker, íconos propios
```
