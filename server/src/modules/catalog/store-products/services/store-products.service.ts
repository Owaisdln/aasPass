import {
  InternalServerErrorException,
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';

import { AvailabilityStatus, Prisma, StoreProduct } from '@prisma/client';

import { PrismaService } from '../../../../infrastructure/prisma/prisma.service';
import { SupabaseService } from '../../../../infrastructure/supabase/supabase.service';
import { CatalogUpdatesGateway } from '../../../realtime/catalog-updates.gateway';

import { CreateStoreProductDto } from '../dto/create-store-product.dto';
import { UpdateStoreProductDto } from '../dto/update-store-product.dto';
import { StoreProductResponseDto } from '../dto/store-product-response.dto';
import { StoreProductMapper } from '../mappers/store-product.mapper';

@Injectable()
export class StoreProductsService {
  private readonly logger = new Logger(StoreProductsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogUpdates: CatalogUpdatesGateway,
    private readonly supabase: SupabaseService,
    private readonly config: ConfigService,
  ) {}

  async create(
    userId: string,
    dto: CreateStoreProductDto,
  ): Promise<StoreProductResponseDto> {
    const store = await this.resolveOwnStore(userId);

    await this.ensureMasterProductExists(dto.masterProductId);

    await this.ensureStoreProductDoesNotExist(store.id, dto.masterProductId);

    this.validatePricing(dto.mrp, dto.sellingPrice);

    let storeProduct: StoreProduct;
    try {
      storeProduct = await this.prisma.storeProduct.create({
        data: {
          storeId: store.id,
          masterProductId: dto.masterProductId,
          mrp: dto.mrp,
          sellingPrice: dto.sellingPrice,
          availabilityStatus:
            dto.availabilityStatus ?? AvailabilityStatus.AVAILABLE,
          trackInventory: dto.trackInventory ?? true,
          isFeatured: dto.isFeatured ?? false,
          displayOrder: dto.displayOrder ?? 0,
          createdBy: userId,
          updatedBy: userId,
        },
      });
    } catch (error) {
      this.handlePrismaError(error);
    }
    this.catalogUpdates.notifyCatalogUpdated();
    return StoreProductMapper.toResponse(storeProduct);
  }

  async findMine(userId: string): Promise<StoreProductResponseDto[]> {
    const store = await this.resolveOwnStore(userId);

    const storeProducts = await this.prisma.storeProduct.findMany({
      where: {
        storeId: store.id,
        deletedAt: null,
      },
      orderBy: [
        {
          displayOrder: 'asc',
        },
        {
          createdAt: 'desc',
        },
      ],
    });

    return storeProducts.map((storeProduct) =>
      StoreProductMapper.toResponse(storeProduct),
    );
  }

  async findMineById(
    userId: string,
    id: string,
  ): Promise<StoreProductResponseDto> {
    const store = await this.resolveOwnStore(userId);

    const storeProduct = await this.findStoreProduct(id, store.id);

    return StoreProductMapper.toResponse(storeProduct);
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateStoreProductDto,
  ): Promise<StoreProductResponseDto> {
    const store = await this.resolveOwnStore(userId);

    const existing = await this.findStoreProduct(id, store.id);

    const mrp = dto.mrp ?? Number(existing.mrp);

    const sellingPrice = dto.sellingPrice ?? Number(existing.sellingPrice);

    this.validatePricing(mrp, sellingPrice);

    const data: Prisma.StoreProductUpdateInput = {
      updatedBy: userId,
    };

    if (dto.mrp !== undefined) {
      data.mrp = dto.mrp;
    }

    if (dto.sellingPrice !== undefined) {
      data.sellingPrice = dto.sellingPrice;
    }

    if (dto.availabilityStatus !== undefined) {
      data.availabilityStatus = dto.availabilityStatus;
    }

    if (dto.trackInventory !== undefined) {
      data.trackInventory = dto.trackInventory;
    }

    if (dto.isFeatured !== undefined) {
      data.isFeatured = dto.isFeatured;
    }

    if (dto.displayOrder !== undefined) {
      data.displayOrder = dto.displayOrder;
    }

    let updated: StoreProduct;
    try {
      updated = await this.prisma.storeProduct.update({
        where: {
          id,
        },
        data,
      });
    } catch (error) {
      this.handlePrismaError(error);
    }
    this.catalogUpdates.notifyCatalogUpdated();
    return StoreProductMapper.toResponse(updated);
  }

  async uploadImage(
    userId: string,
    id: string,
    file: Express.Multer.File,
  ): Promise<StoreProductResponseDto> {
    const store = await this.resolveOwnStore(userId);
    const existing = await this.findStoreProduct(id, store.id);
    const extensionByType: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    };
    const extension = extensionByType[file.mimetype];

    if (
      !extension ||
      !file.buffer?.length ||
      !this.hasValidImageSignature(file.buffer, file.mimetype)
    ) {
      throw new BadRequestException('The uploaded image is invalid.');
    }

    const objectKey = `store-products/${store.id}/${id}/${randomUUID()}.${extension}`;
    const bucket = this.config.getOrThrow<string>('supabase.catalogBucket');
    const { error: uploadError } = await this.supabase
      .getAdminClient()
      .storage.from(bucket)
      .upload(objectKey, file.buffer, {
        contentType: file.mimetype,
        cacheControl: '3600',
        upsert: false,
      });

    if (uploadError) {
      throw new InternalServerErrorException(
        `Product image upload failed: ${uploadError.message}`,
      );
    }

    let updated: StoreProduct;
    try {
      updated = await this.prisma.storeProduct.update({
        where: { id: existing.id },
        data: { imageKey: objectKey, updatedBy: userId },
      });
    } catch (error) {
      const { error: cleanupError } = await this.supabase
        .getAdminClient()
        .storage.from(bucket)
        .remove([objectKey]);
      if (cleanupError) {
        this.logger.error(
          `Could not remove orphaned product image ${objectKey}: ${cleanupError.message}`,
        );
      }
      throw error;
    }

    if (existing.imageKey) {
      const { error: removeError } = await this.supabase
        .getAdminClient()
        .storage.from(bucket)
        .remove([existing.imageKey]);
      if (removeError) {
        this.logger.warn(
          `Could not remove replaced product image ${existing.imageKey}: ${removeError.message}`,
        );
      }
    }

    this.catalogUpdates.notifyCatalogUpdated();
    return StoreProductMapper.toResponse(updated);
  }

  async removeImage(userId: string, id: string): Promise<void> {
    const store = await this.resolveOwnStore(userId);
    const existing = await this.findStoreProduct(id, store.id);

    if (!existing.imageKey) {
      return;
    }

    await this.prisma.storeProduct.update({
      where: { id: existing.id },
      data: { imageKey: null, updatedBy: userId },
    });

    const bucket = this.config.getOrThrow<string>('supabase.catalogBucket');
    const { error } = await this.supabase
      .getAdminClient()
      .storage.from(bucket)
      .remove([existing.imageKey]);
    if (error) {
      this.logger.warn(
        `Product photo ${existing.imageKey} was unlinked but could not be removed from storage: ${error.message}`,
      );
    }

    this.catalogUpdates.notifyCatalogUpdated();
  }

  async remove(userId: string, id: string): Promise<void> {
    const store = await this.resolveOwnStore(userId);

    const existing = await this.findStoreProduct(id, store.id);

    try {
      await this.prisma.storeProduct.update({
        where: {
          id: existing.id,
        },
        data: {
          deletedAt: new Date(),
          updatedBy: userId,
          isFeatured: false,
          availabilityStatus: AvailabilityStatus.HIDDEN,
        },
      });
    } catch (error) {
      this.handlePrismaError(error);
    }
    if (existing.imageKey) {
      const { error } = await this.supabase
        .getAdminClient()
        .storage.from(this.config.getOrThrow<string>('supabase.catalogBucket'))
        .remove([existing.imageKey]);
      if (error) {
        this.logger.warn(
          `Could not remove deleted store product image ${existing.imageKey}: ${error.message}`,
        );
      }
    }
    this.catalogUpdates.notifyCatalogUpdated();
  }

  private async resolveOwnStore(userId: string) {
    const store = await this.prisma.store.findUnique({
      where: {
        ownerId: userId,
      },
    });

    if (!store) {
      throw new NotFoundException('Store not found for the current user');
    }

    return store;
  }

  private async ensureMasterProductExists(
    masterProductId: string,
  ): Promise<void> {
    const product = await this.prisma.masterProduct.findFirst({
      where: {
        id: masterProductId,
        deletedAt: null,
      },
      select: {
        id: true,
      },
    });

    if (!product) {
      throw new NotFoundException('Master product not found');
    }
  }

  private async ensureStoreProductDoesNotExist(
    storeId: string,
    masterProductId: string,
  ): Promise<void> {
    const existing = await this.prisma.storeProduct.findUnique({
      where: {
        storeId_masterProductId: {
          storeId,
          masterProductId,
        },
      },
      select: {
        id: true,
        deletedAt: true,
      },
    });

    if (existing) {
      throw new ConflictException(
        existing.deletedAt
          ? 'This product has previously been removed from the store and cannot be recreated with the same store-product relationship'
          : 'This product is already listed in the store',
      );
    }
  }

  private async findStoreProduct(
    id: string,
    storeId: string,
  ): Promise<StoreProduct> {
    const storeProduct = await this.prisma.storeProduct.findFirst({
      where: {
        id,
        storeId,
        deletedAt: null,
      },
    });

    if (!storeProduct) {
      throw new NotFoundException('Store product not found');
    }

    return storeProduct;
  }

  private validatePricing(mrp: number, sellingPrice: number): void {
    if (sellingPrice > mrp) {
      throw new ConflictException('Selling price cannot be greater than MRP');
    }
  }

  private hasValidImageSignature(buffer: Buffer, mimeType: string): boolean {
    if (mimeType === 'image/jpeg') {
      return (
        buffer.length >= 3 &&
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer[2] === 0xff
      );
    }
    if (mimeType === 'image/png') {
      return buffer
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    }
    if (mimeType === 'image/webp') {
      return (
        buffer.length >= 12 &&
        buffer.toString('ascii', 0, 4) === 'RIFF' &&
        buffer.toString('ascii', 8, 12) === 'WEBP'
      );
    }
    return false;
  }

  private handlePrismaError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        throw new ConflictException(
          'This product is already listed in the store',
        );
      }

      if (error.code === 'P2025') {
        throw new NotFoundException('Store product not found');
      }

      if (error.code === 'P2003') {
        throw new ConflictException(
          'Store product references an invalid record',
        );
      }
    }

    throw error;
  }
}
