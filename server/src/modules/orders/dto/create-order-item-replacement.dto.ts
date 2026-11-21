import { IsOptional, IsString, IsUUID, Length } from 'class-validator';

export class CreateOrderItemReplacementDto {
  @IsUUID()
  replacementStoreProductId: string;

  @IsOptional()
  @IsString()
  @Length(1, 500)
  merchantReason?: string;
}
