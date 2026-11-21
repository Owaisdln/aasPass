import {
  Body,
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';

import { AuthenticatedUser } from '../../../auth/decorators/authenticated-user.decorator';
import { SupabaseAuthGuard } from '../../../auth/guards/supabase-auth.guard';

import { CurrentUser } from '../../../../common/identity/current-user.model';

import { CreateStoreProductDto } from '../dto/create-store-product.dto';
import { UpdateStoreProductDto } from '../dto/update-store-product.dto';
import { StoreProductResponseDto } from '../dto/store-product-response.dto';
import { StoreProductsService } from '../services/store-products.service';

@Controller('catalog/store-products')
@UseGuards(SupabaseAuthGuard)
export class StoreProductsController {
  constructor(private readonly storeProductsService: StoreProductsService) {}

  @Post('me')
  async create(
    @AuthenticatedUser()
    currentUser: CurrentUser,
    @Body()
    dto: CreateStoreProductDto,
  ): Promise<StoreProductResponseDto> {
    return this.storeProductsService.create(currentUser.id, dto);
  }

  @Get('me')
  async findMine(
    @AuthenticatedUser()
    currentUser: CurrentUser,
  ): Promise<StoreProductResponseDto[]> {
    return this.storeProductsService.findMine(currentUser.id);
  }

  @Get('me/:id')
  async findMineById(
    @AuthenticatedUser()
    currentUser: CurrentUser,
    @Param('id')
    id: string,
  ): Promise<StoreProductResponseDto> {
    return this.storeProductsService.findMineById(currentUser.id, id);
  }

  @Patch('me/:id')
  async update(
    @AuthenticatedUser()
    currentUser: CurrentUser,
    @Param('id')
    id: string,
    @Body()
    dto: UpdateStoreProductDto,
  ): Promise<StoreProductResponseDto> {
    return this.storeProductsService.update(currentUser.id, id, dto);
  }

  @Post('me/:id/image')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 },
      fileFilter: (_request, file, callback) => {
        if (
          !['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)
        ) {
          callback(
            new BadRequestException('Upload a JPEG, PNG, or WebP image.'),
            false,
          );
          return;
        }

        callback(null, true);
      },
    }),
  )
  async uploadImage(
    @AuthenticatedUser()
    currentUser: CurrentUser,
    @Param('id')
    id: string,
    @UploadedFile()
    file?: Express.Multer.File,
  ): Promise<StoreProductResponseDto> {
    if (!file) {
      throw new BadRequestException('Choose an image to upload.');
    }

    return this.storeProductsService.uploadImage(currentUser.id, id, file);
  }

  @Delete('me/:id/image')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeImage(
    @AuthenticatedUser()
    currentUser: CurrentUser,
    @Param('id')
    id: string,
  ): Promise<void> {
    return this.storeProductsService.removeImage(currentUser.id, id);
  }

  @Delete('me/:id')
  async remove(
    @AuthenticatedUser()
    currentUser: CurrentUser,
    @Param('id')
    id: string,
  ): Promise<void> {
    return this.storeProductsService.remove(currentUser.id, id);
  }
}
