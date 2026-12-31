type ApiResponseBase = {
  statusCode: number;
  timestamp: string;
  requestId: string;
};

type SuccessResponse<T = unknown> = ApiResponseBase & {
  content?: {
    data: T;
    nextCursor?: string;
  };
};

type ErrorResponse = ApiResponseBase & {
  error: {
    name: string;
    url: string;
    details: string[];
  };
};

export type { ApiResponseBase, SuccessResponse, ErrorResponse };
