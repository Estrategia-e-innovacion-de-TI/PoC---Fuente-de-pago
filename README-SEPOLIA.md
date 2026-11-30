# Version Sepolia sin MetaMask

Variante para pruebas con usuarios no tecnicos. Los usuarios entran con su correo (wallet embebida de thirdweb) y el gas lo patrocina thirdweb. La version local original (`frontend/`, `FuentePagoFactory`) no se modifica.

> Estado: `npm test` pasa (45 pruebas), la factory esta desplegada en Sepolia y el login por correo con creacion de obligaciones patrocinada funciona. El resto del flujo (pasos 1 a 10) esta implementado; el limite de patrocinio gratuito en testnet no esta confirmado.

## Que hace el front (`frontend-sepolia/`)
- Mismo diseno y estructura que el front original, sin MetaMask.
- Login por correo con codigo de 6 digitos; la sesion se recuerda al recargar y hay boton "Salir".
- **Varias obligaciones por usuario**: selector "Mis obligaciones" y boton "Crear otra obligacion". Cada una es un contrato `FuentePagoDemo` independiente, con su estado, acciones y eventos.
- Tarjetas de estado que se refrescan tras cada accion, texto con el siguiente paso recomendado y botones habilitados solo cuando la accion es posible.
- Cada accion se simula antes de enviarse; los errores del contrato se muestran en espanol y los exitos incluyen enlace a Etherscan.
- Registro de eventos con el historial reciente (ultimos ~45.000 bloques).

## Por que un contrato nuevo (factory abierta)
La `FuentePagoFactory` original solo permite crear obligaciones a su `owner` y cada obligacion solo la opera su `administrador`. Si cada tester debe ser administrador de sus propias obligaciones, necesita poder crearlas el mismo. `FuentePagoFactoryAbierta` (`contracts/versión AA/`) hace eso: `crearFuentePago(id)` es publica y `administrador = msg.sender`. No cambia `FuentePagoDemo`. No tiene que ver con quitar MetaMask: es consecuencia del modelo "cada tester administra las suyas". Riesgo: cualquiera puede crear obligaciones y reservar identificadores (spam); es aceptable en testnet, no en produccion. El front usa los identificadores `OBL-<direccion>` (la primera) y `OBL-<direccion>-N` (las siguientes).

## Gas patrocinado y Etherscan
Las transacciones las envia un bundler a traves del contrato EntryPoint, que llama a la obligacion internamente. Por eso en Etherscan no aparecen en la pestana "Transactions" del contrato, sino en **Events** e **Internal Txns** (o buscando el hash que muestra el front). El estado y los eventos si son del contrato de la obligacion, y `msg.sender` es la cuenta del usuario.

## Limites del plan gratuito de thirdweb (segun su pagina de precios)
- 1.000 wallets activas por mes gratis; luego 0,015 USD por usuario.
- 1.000 transacciones patrocinadas incluidas por mes; luego 1 USD por cada 1.000.
- No esta confirmado si las transacciones en Sepolia cuentan contra el cupo; revisarlo en el panel de uso de thirdweb.

## Pasos
1. Cuenta en https://thirdweb.com/dashboard, crear proyecto, copiar el **Client ID**. En el proyecto: restringir dominios permitidos (tu URL de GitHub Pages y `localhost`), habilitar *In-App Wallets* con email y *Gas sponsorship* para Sepolia.
2. Copiar `.env.example` a `.env` en la raiz: `SEPOLIA_RPC_URL` y `DEPLOYER_PRIVATE_KEY` (wallet nueva solo para esto, con Sepolia ETH de un faucet).
3. `npm install` y `npm test`, luego `npm run deploy:sepolia`. Imprime la direccion de la factory y deja los ABI en `frontend-sepolia/src/abi`. Si renombras la carpeta del contrato, no hace falta ajustar nada: Hardhat compila cualquier carpeta dentro de `contracts/`.
4. En `frontend-sepolia/`: copiar `.env.example` a `.env` con `VITE_THIRDWEB_CLIENT_ID` y `VITE_FACTORY_ADDRESS`; `npm install`; `npm run dev`.
5. Publicar `npm run build` (carpeta `dist/`) en GitHub Pages.

## Plan B
Si el patrocinio en testnet tiene limites o la API cambia: Privy (gratis hasta 499 usuarios activos) mas un paymaster; el resto del codigo (ethers + contratos) se reutiliza.
