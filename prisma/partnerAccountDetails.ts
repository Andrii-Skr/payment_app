export const partnerAccountDetails = (entityId: number) => ({
  entities: { where: { entity_id: entityId } },
  _count: {
    select: {
      documents: {
        where: {
          is_deleted: false,
          spec_doc: { some: { is_deleted: false, is_paid: true } },
        },
      },
    },
  },
});
