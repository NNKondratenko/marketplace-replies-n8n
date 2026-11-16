// Response shapes from the marketplace docs (WB: the official example of GET /api/v1/feedbacks and /questions;
// Market: getGoodsFeedbacks / getGoodsQuestions reference; Ozon: /v1/review/list fields). Texts are our own.

export const wbFeedbacks = {
  data: {
    countUnanswered: 2,
    countArchive: 10,
    feedbacks: [
      {
        id: 'YX52RZEBhH9mrcYdEJuD',
        text: 'Отличная книга, быстро доставили',
        pros: 'Качественная печать',
        cons: 'Нет',
        productValuation: 5,
        createdDate: '2026-11-15T10:20:48+03:00',
        answer: null,
        state: 'wbRu',
        productDetails: { imtId: 123456789, nmId: 987654321, productName: 'Молитвослов в твёрдом переплёте', supplierArticle: 'MS-01', brandName: 'Свет' },
        photoLinks: [],
        userName: 'Николай',
        wasViewed: false,
      },
      {
        id: 'Zq81PZEBhH9mrcYdE111',
        text: 'Пришла с помятым углом, обложка поцарапана',
        pros: '',
        cons: 'Упаковка',
        productValuation: 2,
        createdDate: '2026-11-15T12:01:00+03:00',
        answer: null,
        state: 'wbRu',
        productDetails: { nmId: 111222333, productName: 'Календарь настенный 2027', supplierArticle: 'CAL-27' },
        photoLinks: [{ fullSize: 'https://feedback04.wbbasket.ru/x/fs.webp', miniSize: 'https://feedback04.wbbasket.ru/x/ms.webp' }],
        userName: 'Ирина',
      },
    ],
  },
  error: false,
  errorText: '',
  additionalErrors: null,
};

export const wbQuestions = {
  data: {
    countUnanswered: 1,
    countArchive: 5,
    questions: [
      {
        id: '2ncBtX4B9I0UHoornoqG',
        text: 'Какой размер страниц?',
        createdDate: '2026-11-15T11:18:08.769513469Z',
        state: 'suppliersPortalSynch',
        answer: null,
        productDetails: { imtId: 11157265, nmId: 987654321, productName: 'Молитвослов в твёрдом переплёте', supplierArticle: 'MS-01' },
        wasViewed: false,
        isWarned: false,
      },
    ],
  },
  error: false,
  errorText: '',
  additionalErrors: null,
};

export const ozonReviews = {
  has_next: false,
  last_id: '',
  reviews: [
    { id: '01923e1c-8e2d-7c6b-b1f0-4a2c5e6f7a81', sku: 1234567890, text: 'Всё понравилось, буду заказывать ещё', rating: 5, published_at: '2026-11-15T08:00:00Z', status: 'UNPROCESSED', comments_amount: 0, photos_amount: 0, videos_amount: 0, order_status: 'DELIVERED', is_rating_participant: true },
  ],
};

export const ymFeedbacks = {
  status: 'OK',
  result: {
    feedbacks: [
      {
        feedbackId: 459982133,
        createdAt: '2026-11-15T09:12:00+03:00',
        needReaction: true,
        identifiers: { orderId: 51000123, offerId: 'BOOK-777' },
        author: 'Елена',
        description: { advantages: 'Красивое издание', disadvantages: 'Долго ехала', comment: 'В целом довольна' },
        media: { photos: [], videos: [] },
        statistics: { rating: 4, commentsCount: 0, recommended: true, paidAmount: 0 },
      },
    ],
    paging: {},
  },
};

export const ymQuestions = {
  status: 'OK',
  result: {
    questions: [
      { questionIdentifiers: { id: 8800111, offerId: 'BOOK-777', categoryId: 90829 }, businessId: 123456, text: 'Есть ли закладка-ляссе?', createdAt: '2026-11-15T10:00:00+03:00', votes: { likes: 0, dislikes: 0 }, author: { type: 'USER', name: 'Покупатель' } },
      { questionIdentifiers: { id: 8800112, offerId: 'BOOK-777', categoryId: 90829 }, businessId: 123456, text: 'Ответ бренда', createdAt: '2026-11-15T10:05:00+03:00', votes: { likes: 0, dislikes: 0 }, author: { type: 'BUSINESS', name: 'Магазин' } },
    ],
    paging: {},
    totalCount: 2,
  },
};
