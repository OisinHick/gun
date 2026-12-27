#!/bin/sh

# README
# curl -fsSL https://raw.githubusercontent.com/amark/gun/master/examples/install.sh | sh
# wget -O - https://raw.githubusercontent.com/amark/gun/master/examples/install.sh | sh
# to install a GUN relay into current folder.
# Should work most places other than Windows
# macOS, Debian, Ubuntu, Fedora, RHEL, CentOS,
# Alpine, Arch, BSD, Termux, Android, shared hosting, etc.
# PORT=8765, VERSION=master, HTTPS_CERT, HTTPS_KEY, PUBLIC_DIR

echo "installing/updating git & npm"
#debian/ubuntu
apt-get update -y
apt-get install -y git
apt-get install -y git-core
apt-get install -y nodejs npm
#fedora/openSUSE
yum check-update -y
yum install -y git
yum install -y git-core
yum install -y nodejs npm
#alpine 
apk update -y
apk add -y git 
apk add -y git-core
apk add -y nodejs npm 
#Arch
pacman -Syu --noconfirm
pacman -S --noconfirm git
pacman -S --noconfirm git-core
pacman -S --noconfirm nodejs npm
#RHEL
dnf install -y git
dnf install -y git-core
dnf install -y nodejs npm
#zypper
zypper --non-interactive install git
zypper --non-interactive install git-core
zypper --non-interactive install nodejs npm
#android/termux
pkg update -y
pkg install -y git nodejs npm -y

# gun!
echo "installing/updating gun"
# Use this folder if it already is GUN, else clone into it, or into ./gun when it has other files. Never go
# on in another repository: the checkout below throws away local changes.
{ [ -f gun.js ] && git status; } || git clone https://github.com/amark/gun . || { { [ -f gun/gun.js ] || git clone https://github.com/amark/gun; } && cd gun; } || exit 1
git checkout .
git checkout master
git checkout "$VERSION"
git pull

mkdir -p node_modules
node -v || { git clone https://github.com/isaacs/nave; . ./nave/nave.sh usemain stable; }
npm install . || { echo "failed, try reinstall after running: rm -rf '$(command -v node)' '$(command -v npm)'"; exit 1; }
[ "1" = "$EXIT" ] && exit 0 # an update by lib/service.js, which restarts the relay itself
npm start &
echo 'if the "hello" message DOES NOT print then try again replacing `| sh` with `| sudo sh`'
