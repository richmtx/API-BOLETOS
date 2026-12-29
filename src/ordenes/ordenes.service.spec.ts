import { ConflictException, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { Evento } from '../eventos/evento.entity.js';
import { ExpiracionesService } from '../expiraciones/expiraciones.service.js';
import { CrearOrdenDto } from './dto/crear-orden.dto.js';
import { EstadoOrden, Orden } from './orden.entity.js';
import { OrdenesService } from './ordenes.service.js';

const unDiaEnMs = 24 * 60 * 60 * 1000;

const eventoDePrueba = (cambios: Partial<Evento> = {}): Evento =>
  ({
    id: 7,
    fecha: new Date(Date.now() + unDiaEnMs),
    precioCentavos: 25000,
    boletosDisponibles: 5,
    ...cambios,
  }) as Evento;

const datosOrden = (cambios: Partial<CrearOrdenDto> = {}): CrearOrdenDto => ({
  eventoId: 7,
  nombreComprador: 'Ana López',
  correoComprador: 'ana@ejemplo.com',
  cantidad: 2,
  ...cambios,
});

describe('OrdenesService', () => {
  let servicio: OrdenesService;
  const manager = {
    findOne: vi.fn(),
    update: vi.fn(),
    create: vi.fn((_entidad: unknown, datos: Partial<Orden>) => datos),
    save: vi.fn((orden: Partial<Orden>) =>
      Promise.resolve({ id: 'uuid-de-prueba', ...orden }),
    ),
  };
  const dataSource = {
    transaction: vi.fn((trabajo: (m: typeof manager) => unknown) =>
      trabajo(manager),
    ),
  };
  const repositorio = { findOneBy: vi.fn(), update: vi.fn() };
  const bitacora = { anotar: vi.fn(), publicar: vi.fn() };
  const expiraciones = { programar: vi.fn() };
  const config = { get: () => '30' };

  beforeEach(async () => {
    vi.clearAllMocks();
    const modulo = await Test.createTestingModule({
      providers: [
        OrdenesService,
        { provide: DataSource, useValue: dataSource },
        { provide: getRepositoryToken(Orden), useValue: repositorio },
        { provide: ExpiracionesService, useValue: expiraciones },
        { provide: BitacoraService, useValue: bitacora },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();
    servicio = modulo.get(OrdenesService);
  });

  it('busca el evento con bloqueo pessimistic_write dentro de una transacción', async () => {
    manager.findOne.mockResolvedValue(eventoDePrueba());
    await servicio.crear(datosOrden());
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(manager.findOne).toHaveBeenCalledWith(Evento, {
      where: { id: 7 },
      lock: { mode: 'pessimistic_write' },
    });
  });

  it('calcula el total en el servidor, descuenta boletos y guarda la orden pendiente', async () => {
    manager.findOne.mockResolvedValue(eventoDePrueba());
    const orden = await servicio.crear(datosOrden({ cantidad: 3 }));

    expect(manager.update).toHaveBeenCalledWith(Evento, 7, {
      boletosDisponibles: 2,
    });
    expect(orden).toMatchObject({
      eventoId: 7,
      cantidad: 3,
      precioUnitarioCentavos: 25000,
      totalCentavos: 75000,
      estado: EstadoOrden.Pendiente,
    });
  });

  it('guarda la hora de vencimiento y la programa al terminar la transacción', async () => {
    const ahora = Date.now();
    manager.findOne.mockResolvedValue(eventoDePrueba());
    dataSource.transaction.mockImplementationOnce(async (trabajo) => {
      const guardada = await trabajo(manager);
      expect(expiraciones.programar).not.toHaveBeenCalled();
      return guardada;
    });
    const orden = await servicio.crear(datosOrden());

    const minutos = (orden.expiraEn!.getTime() - ahora) / 60_000;
    expect(minutos).toBeGreaterThanOrEqual(30);
    expect(minutos).toBeLessThan(30.1);
    expect(expiraciones.programar).toHaveBeenCalledExactlyOnceWith(orden);
  });

  it('anota orden_apartada en la transacción y la transmite al terminar', async () => {
    const pasos = [{ id: 1 }];
    bitacora.anotar.mockResolvedValueOnce(pasos);
    manager.findOne.mockResolvedValue(eventoDePrueba());
    dataSource.transaction.mockImplementationOnce(async (trabajo) => {
      const guardada = await trabajo(manager);
      expect(bitacora.anotar).toHaveBeenCalledExactlyOnceWith(
        manager,
        'uuid-de-prueba',
        [{ tipo: 'orden_apartada' }],
      );
      expect(bitacora.publicar).not.toHaveBeenCalled();
      return guardada;
    });
    await servicio.crear(datosOrden());
    expect(bitacora.publicar).toHaveBeenCalledExactlyOnceWith(pasos);
  });

  it('crea la orden aunque Redis falle, y registra una advertencia', async () => {
    const advertencia = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    manager.findOne.mockResolvedValue(eventoDePrueba());
    expiraciones.programar.mockRejectedValueOnce(new Error('sin conexión'));
    await expect(servicio.crear(datosOrden())).resolves.toMatchObject({
      id: 'uuid-de-prueba',
    });
    expect(advertencia).toHaveBeenCalledTimes(1);
    advertencia.mockRestore();
  });

  it('responde 404 si el evento no existe', async () => {
    manager.findOne.mockResolvedValue(null);
    await expect(servicio.crear(datosOrden())).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(manager.save).not.toHaveBeenCalled();
    expect(expiraciones.programar).not.toHaveBeenCalled();
  });

  it('responde 409 si el evento ya pasó', async () => {
    manager.findOne.mockResolvedValue(
      eventoDePrueba({ fecha: new Date(Date.now() - unDiaEnMs) }),
    );
    await expect(servicio.crear(datosOrden())).rejects.toThrow(
      new ConflictException('El evento ya pasó'),
    );
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('responde 409 indicando cuántos boletos quedan si no alcanzan', async () => {
    manager.findOne.mockResolvedValue(
      eventoDePrueba({ boletosDisponibles: 1 }),
    );
    await expect(servicio.crear(datosOrden({ cantidad: 2 }))).rejects.toThrow(
      new ConflictException('No hay boletos suficientes: quedan 1'),
    );
    expect(manager.update).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();
  });

  describe('simularFallasCorreo', () => {
    it('guarda la cantidad solo si la orden sigue pendiente y sin vencer', async () => {
      repositorio.update.mockResolvedValue({ affected: 1 });
      await expect(servicio.simularFallasCorreo('a', 3)).resolves.toEqual({
        cantidad: 3,
      });
      const vigente = { id: 'a', estado: EstadoOrden.Pendiente };
      expect(repositorio.update).toHaveBeenCalledExactlyOnceWith(
        [
          {
            ...vigente,
            expiraEn: expect.objectContaining({ type: 'moreThan' }),
          },
          { ...vigente, expiraEn: expect.objectContaining({ type: 'isNull' }) },
        ],
        { fallasCorreoSimuladas: 3 },
      );
    });

    it.each([
      [EstadoOrden.Pendiente, 'La orden ya venció'],
      [EstadoOrden.Pagada, 'La orden no está pendiente: está pagada'],
      [EstadoOrden.Cancelada, 'La orden no está pendiente: está cancelada'],
    ])('responde 409 si no se pudo y está %s', async (estado, mensaje) => {
      repositorio.update.mockResolvedValue({ affected: 0 });
      repositorio.findOneBy.mockResolvedValue({ id: 'a', estado });
      await expect(servicio.simularFallasCorreo('a', 1)).rejects.toThrow(
        new ConflictException(mensaje),
      );
    });

    it('responde 404 si la orden no existe', async () => {
      repositorio.update.mockResolvedValue({ affected: 0 });
      repositorio.findOneBy.mockResolvedValue(null);
      await expect(servicio.simularFallasCorreo('a', 1)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  it('buscarPorId responde 404 si la orden no existe', async () => {
    repositorio.findOneBy.mockResolvedValue(null);
    await expect(
      servicio.buscarPorId('00000000-0000-4000-8000-000000000000'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
