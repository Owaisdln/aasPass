import { IsBoolean } from 'class-validator';

export class UpdateStoreAvailabilityDto {
  @IsBoolean()
  isActive: boolean;
}
