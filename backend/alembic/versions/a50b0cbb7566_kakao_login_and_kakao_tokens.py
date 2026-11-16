"""Add Kakao login to the account schema.

Revision ID: a50b0cbb7566
Revises: 53bba0e43de9
"""
import sqlalchemy as sa
from alembic import op

revision = "a50b0cbb7566"
down_revision = "53bba0e43de9"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("users") as users:
        users.add_column(sa.Column("auth_provider", sa.String(10), server_default="google", nullable=False))
        users.add_column(sa.Column("kakao_id", sa.String(32), nullable=True))
        users.alter_column("google_sub", existing_type=sa.String(255), nullable=True)
        users.create_unique_constraint("uq_users_kakao_id", ["kakao_id"])
    op.create_table(
        "kakao_tokens",
        sa.Column("user_id", sa.BigInteger().with_variant(sa.Integer(), "sqlite"), nullable=False),
        sa.Column("access_token", sa.Text(), nullable=False),
        sa.Column("refresh_token", sa.Text()),
        sa.Column("access_expires_at", sa.DateTime(), nullable=False),
        sa.Column("refresh_expires_at", sa.DateTime()),
        sa.Column("scopes", sa.String(255)),
        sa.ForeignKeyConstraint(["user_id"], ["users.user_id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id"),
        mysql_charset="utf8mb4",
        mysql_engine="InnoDB",
    )


def downgrade():
    op.drop_table("kakao_tokens")
    with op.batch_alter_table("users") as users:
        users.drop_constraint("uq_users_kakao_id", type_="unique")
        users.alter_column("google_sub", existing_type=sa.String(255), nullable=False)
        users.drop_column("kakao_id")
        users.drop_column("auth_provider")
