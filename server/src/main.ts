import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { ConfigService } from '@nestjs/config';

import { isCorsOriginAllowed } from './common/cors-origin';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Standard security headers (no-sniff, frame-deny, HSTS, hides X-Powered-By…).
  app.use(helmet());

  // Validate every request body against its DTO so bad input gets a clear
  // 400 ("price must be a number") instead of reaching the database and
  // failing with a 500. Unknown fields are stripped, not rejected, so older
  // app versions that send extra fields keep working.
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
    }),
  );

  app.enableCors({
    origin: (origin, callback) => {
      const allowed = isCorsOriginAllowed(origin);
      callback(
        allowed ? null : new Error('Origin is not allowed by CORS'),
        allowed,
      );
    },
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  const configService = app.get(ConfigService);
  const port = configService.get<number>('app.port', 3000);

  await app.listen(port);

  console.log(`Server running on http://localhost:${port}`);
}

bootstrap();
