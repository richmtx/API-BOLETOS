import { CanActivate, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { leerModoDemo } from './modo-demo.js';

/** Sin modo demo, la ruta responde como si no existiera. */
@Injectable()
export class ModoDemoGuard implements CanActivate {
  private readonly modoDemo: boolean;

  constructor(config: ConfigService) {
    this.modoDemo = leerModoDemo(config);
  }

  canActivate(): boolean {
    if (!this.modoDemo) throw new NotFoundException('La ruta no existe');
    return true;
  }
}
