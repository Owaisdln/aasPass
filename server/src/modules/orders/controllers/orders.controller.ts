import {
  Body,
  Controller,
  Get,
  Patch,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';

import { AuthenticatedUser } from '../../auth/decorators/authenticated-user.decorator';
import { SupabaseAuthGuard } from '../../auth/guards/supabase-auth.guard';

import { CurrentUser } from '../../../common/identity/current-user.model';

import { CancelOrderDto } from '../dto/cancel-order.dto';
import { CreateOrderDto } from '../dto/create-order.dto';
import { CreateOrderItemReplacementDto } from '../dto/create-order-item-replacement.dto';
import { OrderResponseDto } from '../dto/order-response.dto';
import { RespondToOrderItemReplacementDto } from '../dto/respond-to-order-item-replacement.dto';
import { UpdateOrderStatusDto } from '../dto/update-order-status.dto';
import { OrdersService } from '../services/orders.service';

@Controller('orders')
@UseGuards(SupabaseAuthGuard)
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
  ) {}

  @Post()
  async create(
    @AuthenticatedUser()
    currentUser: CurrentUser,
    @Body()
    dto: CreateOrderDto,
  ): Promise<OrderResponseDto> {
    return this.ordersService.create(
      currentUser.id,
      dto,
    );
  }

  @Get()
  async findAll(
    @AuthenticatedUser()
    currentUser: CurrentUser,
  ): Promise<OrderResponseDto[]> {
    return this.ordersService.findAll(
      currentUser.id,
    );
  }

  @Get('store/me')
  async findStoreOrders(
    @AuthenticatedUser() currentUser: CurrentUser,
  ): Promise<OrderResponseDto[]> {
    return this.ordersService.findStoreOrders(currentUser.id);
  }

  @Get('store/me/:id')
  async findStoreOrder(
    @AuthenticatedUser() currentUser: CurrentUser,
    @Param('id') id: string,
  ): Promise<OrderResponseDto> {
    return this.ordersService.findStoreOrder(currentUser.id, id);
  }

  @Patch('store/me/:id/status')
  async updateStoreOrderStatus(
    @AuthenticatedUser() currentUser: CurrentUser,
    @Param('id') id: string,
    @Body() dto: UpdateOrderStatusDto,
  ): Promise<OrderResponseDto> {
    return this.ordersService.updateStoreOrderStatus(
      currentUser.id,
      id,
      dto.status,
      dto.remarks,
    );
  }

  @Post('store/me/:orderId/items/:orderItemId/replacements')
  async proposeOrderItemReplacement(
    @AuthenticatedUser() currentUser: CurrentUser,
    @Param('orderId') orderId: string,
    @Param('orderItemId') orderItemId: string,
    @Body() dto: CreateOrderItemReplacementDto,
  ): Promise<OrderResponseDto> {
    return this.ordersService.proposeOrderItemReplacement(
      currentUser.id,
      orderId,
      orderItemId,
      dto,
    );
  }

  @Post(':orderId/replacements/:replacementId/respond')
  async respondToOrderItemReplacement(
    @AuthenticatedUser() currentUser: CurrentUser,
    @Param('orderId') orderId: string,
    @Param('replacementId') replacementId: string,
    @Body() dto: RespondToOrderItemReplacementDto,
  ): Promise<OrderResponseDto> {
    return this.ordersService.respondToOrderItemReplacement(
      currentUser.id,
      orderId,
      replacementId,
      dto,
    );
  }

  @Get(':id')
  async findOne(
    @AuthenticatedUser()
    currentUser: CurrentUser,
    @Param('id')
    id: string,
  ): Promise<OrderResponseDto> {
    return this.ordersService.findOne(
      currentUser.id,
      id,
    );
  }

  @Post(':id/cancel')
  async cancel(
    @AuthenticatedUser()
    currentUser: CurrentUser,
    @Param('id')
    id: string,
    @Body()
    dto: CancelOrderDto,
  ): Promise<OrderResponseDto> {
    return this.ordersService.cancel(
      currentUser.id,
      id,
      dto.reason,
    );
  }
}