declare module "sslcommerz-lts" {
  export type SslCommerzLtsInitData = Record<string, unknown>;
  export type SslCommerzLtsResponse = Record<string, unknown>;

  export default class SSLCommerzPayment {
    constructor(store_id: string, store_password: string, is_live?: boolean);
    init(data: SslCommerzLtsInitData, url?: string | false, method?: string): Promise<SslCommerzLtsResponse>;
    validate(data: { val_id: string | number }, url?: string | false, method?: string): Promise<SslCommerzLtsResponse>;
    initiateRefund(
      data: { refund_amount: string | number; refund_remarks: string; bank_tran_id: string; refe_id: string },
      url?: string | false,
      method?: string,
    ): Promise<SslCommerzLtsResponse>;
    refundQuery(data: { refund_ref_id: string }, url?: string | false, method?: string): Promise<SslCommerzLtsResponse>;
    transactionQueryByTransactionId(data: { tran_id: string }, url?: string | false, method?: string): Promise<SslCommerzLtsResponse>;
    transactionQueryBySessionId(data: { sessionkey: string }, url?: string | false, method?: string): Promise<SslCommerzLtsResponse>;
  }
}
