import Stripe from 'stripe';
import { QueryFailedError } from 'typeorm';
import { codigoDeError } from './codigo-de-error.js';

const conCodigo = (code: string) =>
  Object.assign(new Error('dato-privado'), { code });

describe('codigoDeError', () => {
  it.each([
    [
      'de MySQL',
      new QueryFailedError('consulta', [], conCodigo('ER_LOCK_DEADLOCK')),
      'ER_LOCK_DEADLOCK',
    ],
    ['de conexión', conCodigo('ECONNREFUSED'), 'ECONNREFUSED'],
    [
      'de Stripe con código',
      new Stripe.errors.StripeInvalidRequestError({
        type: 'invalid_request_error',
        code: 'resource_missing',
      }),
      'resource_missing',
    ],
    [
      'de Stripe sin código',
      new Stripe.errors.StripeConnectionError({
        type: 'api_error',
        message: 'dato-privado',
      }),
      'StripeConnectionError',
    ],
    ['desconocido', new Error('dato-privado'), 'error inesperado'],
  ])('de un error %s devuelve solo su código', (_caso, error, codigo) => {
    expect(codigoDeError(error)).toBe(codigo);
  });
});
