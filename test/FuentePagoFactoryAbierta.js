const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("FuentePagoFactoryAbierta", function () {
  async function deployFixture() {
    const [a, b] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("FuentePagoFactoryAbierta");
    const factory = await Factory.deploy();
    await factory.waitForDeployment();
    return { factory, a, b };
  }

  it("cualquier cuenta crea su obligacion y queda como administradora", async function () {
    const { factory, a, b } = await deployFixture();
    await expect(factory.connect(b).crearFuentePago("OBL-B"))
      .to.emit(factory, "ObligacionDesplegada");
    const direccion = await factory.obligacionPorIdentificador("OBL-B");
    const obligacion = await ethers.getContractAt("FuentePagoDemo", direccion);
    expect(await obligacion.administrador()).to.equal(b.address);

    await expect(
      obligacion.connect(a).crearObligacion("X", 1000, 120)
    ).to.be.revertedWithCustomError(obligacion, "NoAutorizado");
    await obligacion.connect(b).crearObligacion("X", 1000, 120);
    expect(await factory.totalObligaciones()).to.equal(1n);
  });

  it("rechaza identificadores vacios y duplicados", async function () {
    const { factory, a, b } = await deployFixture();
    await expect(factory.crearFuentePago(""))
      .to.be.revertedWithCustomError(factory, "IdentificadorVacio");
    await factory.crearFuentePago("OBL-1");
    await expect(factory.connect(b).crearFuentePago("OBL-1"))
      .to.be.revertedWithCustomError(factory, "IdentificadorDuplicado");
  });
});
