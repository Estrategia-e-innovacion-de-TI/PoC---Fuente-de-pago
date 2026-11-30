# Version Sepolia sin MetaMask

Variante para pruebas con usuarios no tecnicos. Los usuarios entran con su correo (wallet embebida de thirdweb) y el gas lo patrocina thirdweb. La version local original (`frontend/`, `FuentePagoFactory`) no se modifica.

> Estado: `npm test` pasa (45 pruebas) y `npm run build` del front compila (los imports de thirdweb resuelven). **Falta el spike real**: login por correo + 1 transaccion patrocinada en Sepolia, que necesita tu Client ID y la factory desplegada. Tampoco se ha confirmado el limite de patrocinio gratuito en testnet.

## Por que un contrato nuevo (factory abierta)
La `FuentePagoFactory` original solo permite crear obligaciones a su `owner` y cada obligacion solo la opera su `administrador`. Si cada tester debe ser administrador de su propia obligacion, necesita poder crearla el mismo. `FuentePagoFactoryAbierta` (`contracts/v2/`) hace eso: `crearFuentePago(id)` es publica y `administrador = msg.sender`. No cambia `FuentePagoDemo`. No tiene que ver con quitar MetaMask: es consecuencia del modelo "cada tester administra la suya". Riesgo: cualquiera puede crear obligaciones y reservar identificadores (spam); es aceptable en testnet, no en produccion. Por eso el front usa el identificador `OBL-<direccion>`.

## Pasos
1. Cuenta en https://thirdweb.com/dashboard, crear proyecto, copiar el **Client ID**. En el proyecto: restringir dominios permitidos (tu URL de GitHub Pages y `localhost`), habilitar *In-App Wallets* con email y *Gas sponsorship* para Sepolia.
2. Copiar `.env.example` a `.env` en la raiz: `SEPOLIA_RPC_URL` y `DEPLOYER_PRIVATE_KEY` (wallet nueva solo para esto, con Sepolia ETH de un faucet).
3. `npm install` y `npm test`, luego `npm run deploy:sepolia`. Imprime la direccion de la factory y deja los ABI en `frontend-sepolia/src/abi`.
4. En `frontend-sepolia/`: copiar `.env.example` a `.env` con `VITE_THIRDWEB_CLIENT_ID` y `VITE_FACTORY_ADDRESS`; `npm install`; `npm run dev`.
5. Publicar `npm run build` (carpeta `dist/`) en GitHub Pages.

## Plan B
Si el patrocinio en testnet tiene limites o la API cambia: Privy (gratis hasta 499 usuarios activos) mas un paymaster; el resto del codigo (ethers + contratos) se reutiliza.
