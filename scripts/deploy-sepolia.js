const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log("Desplegando con:", deployer.address);

  const Factory = await hre.ethers.getContractFactory("FuentePagoFactoryAbierta");
  const factory = await Factory.deploy();
  await factory.waitForDeployment();
  const address = await factory.getAddress();
  console.log("FuentePagoFactoryAbierta desplegada en:", address);

  const abiDir = path.join(__dirname, "..", "frontend-sepolia", "src", "abi");
  fs.mkdirSync(abiDir, { recursive: true });
  const read = (p) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts", "contracts", p), "utf8")).abi;
  fs.writeFileSync(path.join(abiDir, "FuentePagoFactoryAbierta.json"), JSON.stringify(read("v2/FuentePagoFactoryAbierta.sol/FuentePagoFactoryAbierta.json"), null, 2));
  fs.writeFileSync(path.join(abiDir, "FuentePagoDemo.json"), JSON.stringify(read("FuentePagoDemo.sol/FuentePagoDemo.json"), null, 2));

  console.log("\nPon en frontend-sepolia/.env: VITE_FACTORY_ADDRESS=" + address);
  console.log("Verificacion opcional: npx hardhat verify --network sepolia " + address);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
