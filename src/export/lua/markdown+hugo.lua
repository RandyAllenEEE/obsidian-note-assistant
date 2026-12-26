package.path=debug.getinfo(1).source:match("(.*[/\\])"):sub(2) .. "?.lua;" .. package.path

Mode='hugo'

require('markdown')
