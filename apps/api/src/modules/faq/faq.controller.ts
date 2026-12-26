import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CreateFaqDto } from './dto/create-faq.dto';
import { UpdateFaqDto } from './dto/update-faq.dto';
import { FaqService } from './faq.service';

@Controller('faq')
@UseGuards(JwtAuthGuard)
export class FaqController {
  constructor(private readonly faq: FaqService) {}

  @Get()
  list() {
    return this.faq.list();
  }

  @Post()
  create(@Body() dto: CreateFaqDto) {
    return this.faq.create(dto);
  }

  @Get('questions')
  listQuestions() {
    return this.faq.listQuestions();
  }

  @Delete('questions/:id')
  removeQuestion(@Param('id') id: string) {
    return this.faq.removeQuestion(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateFaqDto) {
    return this.faq.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.faq.remove(id);
  }
}
