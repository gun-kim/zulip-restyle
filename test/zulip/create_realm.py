from zerver.actions.create_realm import do_create_realm
from zerver.actions.create_user import do_create_user
from zerver.models import Realm, UserProfile
from zerver.models.users import get_user_by_delivery_email

try:
    realm = Realm.objects.get(string_id="")
except Realm.DoesNotExist:
    realm = do_create_realm(string_id="", name="테스트 부대")

people = [
    ("admin@example.com", "관리자", UserProfile.ROLE_REALM_OWNER),
    ("kim@example.com", "상병 김민준", UserProfile.ROLE_MEMBER),
    ("lee@example.com", "병장 이서연", UserProfile.ROLE_MEMBER),
    ("park@example.com", "대위 박지훈", UserProfile.ROLE_REALM_ADMINISTRATOR),
    ("choi@example.com", "이병 최하은", UserProfile.ROLE_MEMBER),
    ("jung@example.com", "중사 정도윤", UserProfile.ROLE_MEMBER),
    ("kang@example.com", "Alex Kang", UserProfile.ROLE_MEMBER),
    ("guest@example.com", "외부 손님", UserProfile.ROLE_GUEST),
]
for email, name, role in people:
    try:
        get_user_by_delivery_email(email, realm)
    except UserProfile.DoesNotExist:
        do_create_user(email, "testpass123", realm, name, role=role, acting_user=None)
