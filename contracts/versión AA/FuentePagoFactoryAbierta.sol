// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../FuentePagoDemo.sol";

/**
 * @title FuentePagoFactoryAbierta
 * @notice Version para pruebas con usuarios (testnet): cualquier cuenta puede
 * crear su propia obligacion y queda como su administrador. No altera la
 * FuentePagoFactory original, que sigue restringida al owner.
 */
contract FuentePagoFactoryAbierta {

    error IdentificadorDuplicado();
    error IdentificadorVacio();

    address[] public obligaciones;
    mapping(string => address) public obligacionPorIdentificador;

    event ObligacionDesplegada(
        string identificador,
        address contratoObligacion,
        address administrador
    );

    function crearFuentePago(string calldata _identificador)
        external
        returns (address nuevaObligacion)
    {
        if (bytes(_identificador).length == 0) revert IdentificadorVacio();
        if (obligacionPorIdentificador[_identificador] != address(0)) {
            revert IdentificadorDuplicado();
        }

        FuentePagoDemo obligacion = new FuentePagoDemo(msg.sender);
        nuevaObligacion = address(obligacion);

        obligaciones.push(nuevaObligacion);
        obligacionPorIdentificador[_identificador] = nuevaObligacion;

        emit ObligacionDesplegada(_identificador, nuevaObligacion, msg.sender);
    }

    function totalObligaciones() external view returns (uint256) {
        return obligaciones.length;
    }
}
