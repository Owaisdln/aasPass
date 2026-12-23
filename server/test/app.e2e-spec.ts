
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppController } from '../src/app.controller';

describe('AppController (health endpoint)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule =
      await Test.createTestingModule({
        controllers: [AppController],
      }).compile();

    app = moduleFixture.createNestApplication();

    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET / should return backend health status', async () => {
    await request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect({
        success: true,
        message: 'aasPass Backend is running successfully 🚀',
      });
  });
});
