import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { RemediationInternalGuard } from '../auth/guards/remediation-internal.guard';
import { RemediationHttpExceptionFilter } from './filters/remediation-http-exception.filter';
import { NoStoreInterceptor } from './interceptors/no-store.interceptor';
import { RemediationsService } from './remediations.service';
import type { SafeRemediationAttempt } from './remediations.types';

@Controller('internal/remediations')
@UseGuards(RemediationInternalGuard)
@UseFilters(RemediationHttpExceptionFilter)
@UseInterceptors(NoStoreInterceptor)
export class RemediationsController {
  constructor(private readonly remediationsService: RemediationsService) {}

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  async getById(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<SafeRemediationAttempt> {
    return this.remediationsService.getAttemptById(id);
  }
}
