import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { RemediationInternalGuard } from '../auth/guards/remediation-internal.guard';
import { AuthorizeRemediationDto } from './dto/remediations.dto';
import { RemediationHttpExceptionFilter } from './filters/remediation-http-exception.filter';
import { NoStoreInterceptor } from './interceptors/no-store.interceptor';
import { EmptyClaimBodyPipe } from './pipes/empty-claim-body.pipe';
import { RemediationEvidenceProvider } from './remediation-evidence.provider';
import { RemediationsService } from './remediations.service';
import type {
  ClaimRemediationResult,
  RemediationAuthorizationResult,
  SafeRemediationAttempt,
} from './remediations.types';

@Controller('internal/remediations')
@UseGuards(RemediationInternalGuard)
@UseFilters(RemediationHttpExceptionFilter)
@UseInterceptors(NoStoreInterceptor)
export class RemediationsController {
  constructor(
    private readonly remediationsService: RemediationsService,
    private readonly evidenceProvider: RemediationEvidenceProvider,
  ) {}

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  async getById(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<SafeRemediationAttempt> {
    return this.remediationsService.getAttemptById(id);
  }

  @Post('authorize')
  @HttpCode(HttpStatus.OK)
  async authorize(
    @Body() dto: AuthorizeRemediationDto,
  ): Promise<RemediationAuthorizationResult> {
    const evidence = await this.evidenceProvider.getTrustedEvidence();
    return this.remediationsService.authorize({
      incidentId: dto.incidentId,
      targetService: dto.targetService,
      action: dto.action,
      idempotencyKey: dto.idempotencyKey,
      evidence,
    });
  }

  @Post(':id/claim')
  @HttpCode(HttpStatus.OK)
  async claim(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(EmptyClaimBodyPipe) _body: unknown,
  ): Promise<ClaimRemediationResult> {
    const evidence = await this.evidenceProvider.getTrustedEvidence();
    return this.remediationsService.claim({
      attemptId: id,
      evidence,
    });
  }
}
