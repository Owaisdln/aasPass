import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';

@Controller()
export class AppController {
  // Health check: polled by the apps' offline banner, so never rate limited.
  @SkipThrottle()
  @Get()
  health() {
    return {
      success: true,
      message: 'aasPass Backend is running successfully 🚀',
    };
  }
}
