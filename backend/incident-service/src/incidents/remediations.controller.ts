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
import {
  AuthorizeRemediationDto,
  ReportAcceptedDto,
  ReportAmbiguousDto,
  ReportFailedDto,
} from './dto/remediations.dto';
import { RemediationHttpExceptionFilter } from './filters/remediation-http-exception.filter';
import { NoStoreInterceptor } from './interceptors/no-store.interceptor';
import { EmptyClaimBodyPipe } from './pipes/empty-claim-body.pipe';
import { RemediationEvidenceProvider } from './remediation-evidence.provider';
import { RemediationExecutionProvider } from './remediation-execution.provider';
import { RemediationsService } from './remediations.service';
import type {
  ClaimRemediationResult,
  RemediationAuthorizationResult,
  RemediationOutcomeResult,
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
    private readonly executionProvider: RemediationExecutionProvider,
  ) {}

  @Get('candidates')
  @HttpCode(HttpStatus.OK)
  async getCandidates() {
    return this.remediationsService.getCandidates();
  }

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
    const evidence = await this.evidenceProvider.getTrustedEvidence({
      operation: 'authorize',
      incidentId: dto.incidentId,
      targetService: dto.targetService,
      action: dto.action,
    });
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
    const evidence = await this.evidenceProvider.getTrustedEvidence({
      operation: 'claim',
      attemptId: id,
    });
    return this.remediationsService.claim({
      attemptId: id,
      evidence,
    });
  }

  @Post(':id/accepted')
  @HttpCode(HttpStatus.OK)
  async reportAccepted(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReportAcceptedDto,
  ): Promise<RemediationOutcomeResult> {
    await this.executionProvider.verifyOutcome({
      attemptId: id,
      outcome: 'accepted',
      claimToken: dto.claimToken,
    });
    return this.remediationsService.reportAccepted({
      attemptId: id,
      claimToken: dto.claimToken,
    });
  }

  @Post(':id/failed')
  @HttpCode(HttpStatus.OK)
  async reportFailed(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReportFailedDto,
  ): Promise<RemediationOutcomeResult> {
    await this.executionProvider.verifyOutcome({
      attemptId: id,
      outcome: 'failed',
      failureCode: dto.failureCode,
      claimToken: dto.claimToken,
    });
    return this.remediationsService.reportFailed({
      attemptId: id,
      claimToken: dto.claimToken,
      failureCode: dto.failureCode,
    });
  }

  @Post(':id/ambiguous')
  @HttpCode(HttpStatus.OK)
  async reportAmbiguous(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReportAmbiguousDto,
  ): Promise<RemediationOutcomeResult> {
    await this.executionProvider.verifyOutcome({
      attemptId: id,
      outcome: 'ambiguous',
      failureCode: dto.failureCode,
      claimToken: dto.claimToken,
    });
    return this.remediationsService.reportAmbiguous({
      attemptId: id,
      claimToken: dto.claimToken,
      failureCode: dto.failureCode,
    });
  }

  @Post(':id/execute')
  @HttpCode(HttpStatus.OK)
  async execute(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReportAcceptedDto,
  ): Promise<RemediationOutcomeResult> {
    return this.executionProvider.executeDeploymentRestart({
      attemptId: id,
      claimToken: dto.claimToken,
    });
  }
}
