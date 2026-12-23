
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { SupabaseService } from './supabase.service';

describe('SupabaseService', () => {
  let service: SupabaseService;

  const mockConfig = {
    'supabase.url': 'https://example.supabase.co',
    'supabase.anonKey': 'test-anon-key',
    'supabase.serviceRoleKey': 'test-service-role-key',
  };

  const mockConfigService = {
    getOrThrow: jest.fn((key: string) => {
      const value = mockConfig[key as keyof typeof mockConfig];

      if (!value) {
        throw new Error(`Missing test configuration: ${key}`);
      }

      return value;
    }),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SupabaseService,
        {
          provide: ConfigService,
          useValue: mockConfigService,
        },
      ],
    }).compile();

    service = module.get<SupabaseService>(SupabaseService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should create an anonymous Supabase client', () => {
    expect(service.getAnonClient()).toBeDefined();
  });

  it('should create an admin Supabase client', () => {
    expect(service.getAdminClient()).toBeDefined();
  });
});
