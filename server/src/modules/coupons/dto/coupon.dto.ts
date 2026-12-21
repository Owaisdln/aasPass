import { CouponDiscountType, FulfillmentType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

/** Store owner creates a coupon for their own store. */
export class CreateCouponDto {
  /** Letters and digits only, 4-20 characters, e.g. SHARMA20. */
  @IsString()
  @Matches(/^[A-Za-z0-9]{4,20}$/, {
    message: 'code must be 4-20 letters or digits (no spaces)',
  })
  code: string;

  @IsString()
  @Length(3, 120)
  title: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  description?: string;

  @IsEnum(CouponDiscountType)
  discountType: CouponDiscountType;

  /** Required for PERCENTAGE coupons. */
  @ValidateIf((dto: CreateCouponDto) => dto.discountType === CouponDiscountType.PERCENTAGE)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(100)
  percentOff?: number;

  /** PERCENTAGE only: "up to ₹X". Omit for no cap. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(100000)
  maxDiscountAmount?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000)
  minOrderAmount?: number;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  endsAt?: Date;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000000)
  usageLimit?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  perUserLimit?: number;
}

/** Editable fields. The code and discount type can't change once created. */
export class UpdateCouponDto {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @Length(3, 120)
  title?: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  description?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(100)
  percentOff?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(100000)
  maxDiscountAmount?: number | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000)
  minOrderAmount?: number;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  endsAt?: Date | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000000)
  usageLimit?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  perUserLimit?: number;
}

/** Customer checks a code against their cart before placing the order. */
export class ValidateCouponDto {
  @IsString()
  @Length(1, 40)
  code: string;

  @IsUUID()
  storeId: string;

  @IsEnum(FulfillmentType)
  fulfillmentType: FulfillmentType;
}

export class CouponResponseDto {
  id: string;
  code: string;
  title: string;
  description: string | null;
  discountType: CouponDiscountType;
  percentOff: number | null;
  maxDiscountAmount: number | null;
  minOrderAmount: number;
  /** null = valid at every store (platform offer). */
  storeId: string | null;
  startsAt: Date;
  endsAt: Date | null;
  usageLimit: number | null;
  perUserLimit: number;
  usedCount: number;
  isActive: boolean;
  createdAt: Date;
}

export class CouponPreviewDto {
  code: string;
  title: string;
  discountType: CouponDiscountType;
  /** Amount taken off the order total. */
  discountAmount: number;
  /** Item total (current prices) the discount was calculated on. */
  subtotal: number;
  deliveryFee: number;
}
