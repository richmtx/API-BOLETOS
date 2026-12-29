import type { Job } from 'bullmq';
import {
  calcularProximoIntento,
  CorreoBoletos,
  OPCIONES_CORREO,
} from './correos.cola.js';

const ahora = 1_800_000_000_000;
const error = new Error('falla');

const trabajo = (attemptsMade: number, finishedOn?: number) =>
  ({ attemptsMade, finishedOn, opts: OPCIONES_CORREO }) as Job<CorreoBoletos>;

describe('calcularProximoIntento', () => {
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(ahora);
  });
  afterEach(() => vi.restoreAllMocks());

  it.each([
    [1, 5_000],
    [2, 10_000],
    [3, 20_000],
    [7, 320_000],
  ])(
    'tras el intento %s espera %s ms, según la configuración de la cola',
    async (intento, espera) => {
      await expect(
        calcularProximoIntento(trabajo(intento), error),
      ).resolves.toEqual(new Date(ahora + espera));
    },
  );

  it('no hay próximo intento cuando ya se agotaron', async () => {
    await expect(
      calcularProximoIntento(trabajo(8, ahora), error),
    ).resolves.toBeNull();
  });
});
