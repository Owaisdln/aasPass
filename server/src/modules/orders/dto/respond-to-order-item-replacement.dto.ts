import { IsBoolean, IsOptional, IsString, Length } from 'class-validator';

export class RespondToOrderItemReplacementDto {
  @IsBoolean()
  accept: boolean;

  @IsOptional()
  @IsString()
  @Length(1, 500)
  customerResponse?: string;
}
