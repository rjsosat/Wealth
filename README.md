# Wealth — web app de finanzas personales (PWA para iPhone)

Gastos, presupuesto con ahorro residual, ritmo y proyección de gasto, recurrentes (con detección automática y calendario), reglas de movimientos, patrimonio neto y metas.


## Conexión con Supabase
Si `.env.local` define `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`, la app pide iniciar sesión y usa el proyecto **Wealth** de Supabase en lugar de los datos locales.

Sin esas variables, la app funciona en modo local con datos de ejemplo.

- **Movimientos:** se registran, editan y eliminan en `transactions`. Lo eliminado pasa por `wealth_deleted_transactions`, así que se puede deshacer.
- **Cuentas:** el saldo parte del último saldo real confirmado (`wealth_account_balances`) y suma los movimientos posteriores. Sin confirmar, se muestra como estimado (~).
- **Transferencias:** son dos filas, `Transfer Out` y `Transfer In`. No cuentan como gasto ni ingreso.
- **Pago de tarjeta:** es una sola fila que baja la cuenta y la deuda de la tarjeta a la vez.
- **Filas sin cuenta:** si el importador guarda un texto libre, la cuenta se reconoce por los últimos dígitos (`accounts.card_last_4` y `wealth_account_settings.aliases`).
- **Tipos de cuenta:** el tipo elegido en Wealth se guarda en `wealth_account_settings` (`kind`, `subtype`, tasa, línea, días y cuota) y manda sobre `accounts.account_type`, que no se modifica.
- **Inversiones:** `wealth_investment_days` guarda el valor de cada día y lo aportado (`net_flow`); `wealth_investment_holdings`, las posiciones. El rendimiento descuenta los aportes.
- **Ventana de pendientes:** al abrir la app muestra los movimientos por confirmar. La ✕ solo la cierra.
- **Por revisar:** sugiere categorías, duplicados y transferencias. Nada se cambia sin confirmación.
- **Moneda:** USD se convierte a PEN con el tipo de cambio de *Ajustes*.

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
