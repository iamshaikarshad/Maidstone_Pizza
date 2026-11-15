import { NextResponse, type NextRequest } from 'next/server';
import { hasRole } from '@mp/types';
import { reportQuerySchema } from '@mp/validation';
import { serverApi } from '@/lib/api-server';
import { salesCsv } from '@/lib/report';
import { currentUser } from '@/lib/supabase-server';

/** Sales report as a CSV download. The API checks the role again. */
export async function GET(request: NextRequest) {
  const user = await currentUser();
  if (!user || !hasRole(user.role, 'manager')) {
    return new NextResponse('Not allowed', { status: 403 });
  }
  const query = reportQuerySchema.safeParse({
    from: request.nextUrl.searchParams.get('from'),
    to: request.nextUrl.searchParams.get('to'),
  });
  if (!query.success) return new NextResponse('Choose a valid date range', { status: 400 });

  const report = await (await serverApi()).admin.salesReport(query.data.from, query.data.to);
  return new NextResponse(salesCsv(report), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="sales-${query.data.from}-to-${query.data.to}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
