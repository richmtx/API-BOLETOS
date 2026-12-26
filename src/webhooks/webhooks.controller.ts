import { Controller, Headers, HttpCode, Post, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { WebhooksService } from './webhooks.service.js';

@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooksService: WebhooksService) {}

  @Post('stripe')
  @HttpCode(200)
  async recibir(
    @Req() peticion: RawBodyRequest<Request>,
    @Headers('stripe-signature') firma?: string,
  ): Promise<{ recibido: true }> {
    await this.webhooksService.procesar(peticion.rawBody, firma);
    return { recibido: true };
  }
}
